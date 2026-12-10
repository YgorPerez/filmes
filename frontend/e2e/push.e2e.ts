// "Avisos neste aparelho" on Meu gosto (#582) over the build, on the
// fixture copy: with the notifications permission granted and a stubbed
// `pushManager`, the switch stores this browser's Inscrição de aviso for
// the logged-in Pessoa, and turning it off removes it. The server has a
// throwaway VAPID key (`playwright.config.ts`), and the subscriptions point
// at the stand-in Google's push service. Each project has
// its own Dono, on the same copy. Then the service worker's side (#584): a
// push delivered through the DevTools protocol shows the Aviso, and its
// click opens the Como foi page.

import {
  castVotes,
  confirmTonight,
  pushSubscriptions,
  recommendSession,
  sessionTonight,
} from '@filmes/engine'
import { createECDH, randomBytes } from 'node:crypto'
import type { Page } from '@playwright/test'
import { localPushEndpoint } from './servers'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  ownOwner,
  ownPerson,
  pastTutorial,
  section,
  sessionLinkOn,
  snap,
  test,
} from './support'

/** A browser's subscription at `endpoint` with real keys, so an Aviso the
 * server sends to it encrypts and reaches the stand-in push service. */
const subscriptionAt = (endpoint: string) => {
  const browserKey = createECDH('prime256v1')
  browserKey.generateKeys()
  return {
    endpoint,
    keys: {
      p256dh: browserKey.getPublicKey().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  }
}

/** A `pushManager` that subscribes without a push service; the
 * subscription outlives a page load, as a real one does. */
function stubPushManager({
  endpoint,
  keys,
}: {
  endpoint: string
  keys: { p256dh: string; auth: string }
}) {
  const KEY = 'stub-push-subscribed'
  const subscribed = () => sessionStorage.getItem(KEY) !== null
  const subscription = {
    endpoint,
    toJSON: () => ({ endpoint, keys }),
    unsubscribe: async () => {
      sessionStorage.removeItem(KEY)
      return true
    },
  }
  const pushManager = {
    getSubscription: async () => (subscribed() ? subscription : null),
    subscribe: async () => {
      sessionStorage.setItem(KEY, '1')
      return subscription
    },
  }
  Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
    get: () => pushManager,
  })
}

test('the switch stores her browser’s subscription and takes it out', async ({
  page,
  context,
}, info) => {
  // Her own Dono and endpoint: two runs of the test at once would store
  // and take out each other's (#1054).
  const { person, email } = await ownOwner('Aviso')
  const endpoint = localPushEndpoint(person)
  await context.grantPermissions(['notifications'])
  await page.addInitScript(stubPushManager, subscriptionAt(endpoint))
  const stored = async () =>
    (await engineRun((engine) => engine.run(pushSubscriptions(person)))).map(
      (s) => s.endpoint,
    )

  await loginAs(page, email)
  await page.goto('/meu-gosto?aba=avisos')
  const avisos = section(page, 'Avisos neste aparelho')
  const toggle = avisos.getByRole('switch', {
    name: 'Receber avisos neste aparelho',
  })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(avisos.getByText(/\(este aparelho\)$/u)).toBeVisible()
  // The Chegou (#657) is one of the kinds she can take or leave.
  await expect(
    avisos.getByRole('checkbox', {
      name: 'Filme da lista chegou num serviço da Casa',
    }),
  ).toBeChecked()
  expect(await stored()).toEqual([endpoint])
  await snap(page, info, 'avisos-ligado', avisos)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(
    avisos.getByText('Nenhum aparelho recebe avisos ainda.'),
  ).toBeVisible()
  expect(await stored()).toEqual([])
})

/** Bruno's Session with `person`, tonight's film confirmed. */
const confirmedSession = (person: string) =>
  engineRun(async (engine) => {
    const opened = await engine.run(
      recommendSession({ attendees: ['dono', person], count: 2 }),
      { owner: 'bruno' },
    )
    if (opened.exitCode !== 0) return opened
    const id = opened.output.session.id
    const tonight = await engine.run(sessionTonight(id))
    if (tonight.exitCode !== 0) return tonight
    const confirmed = await engine.run(
      confirmTonight({ session: id, film: tonight.output!.film }),
      { owner: 'bruno' },
    )
    return confirmed.exitCode === 0
      ? { exitCode: 0 as const, output: id }
      : confirmed
  })

test('a push shows the Aviso, and its click opens the Como foi page', async ({
  page,
  context,
}, info) => {
  const [person, name] =
    info.project.name === 'desktop' ? ['teo', 'Teo'] : ['iara', 'Iara']
  const session = await confirmedSession(person)
  await context.grantPermissions([
    'notifications',
    'clipboard-read',
    'clipboard-write',
  ])
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}/contar`)
  // A tap before the page hydrates copies nothing, and the clipboard
  // holds whatever was there (#1054): tap until the page says it copied.
  const copy = page.getByRole('button', { name: `Copiar link de ${name}` })
  await expect(async () => {
    if (await copy.isVisible()) await copy.click()
    await expect(
      page.getByText(`Copiado. Agora mande para ${name}.`),
    ).toBeVisible({ timeout: 1000 })
  }).toPass()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  // The tab the worker controls, where the click lands.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (navigator.serviceWorker.controller) return
    await new Promise((controlled) =>
      navigator.serviceWorker.addEventListener('controllerchange', controlled, {
        once: true,
      }),
    )
  })

  const devtools = await context.newCDPSession(page)
  const registered = new Promise<string>((resolve) =>
    devtools.on(
      'ServiceWorker.workerRegistrationUpdated',
      ({ registrations }) => {
        const ours = registrations.find((r) => !r.isDeleted)
        if (ours) resolve(ours.registrationId)
      },
    ),
  )
  await devtools.send('ServiceWorker.enable')
  // What the worker asks Chrome to show, read from the worker: Chrome on
  // Linux hands the Aviso to a notification display that drops one now
  // and then (the desktop's daemon, or its own after a few), so
  // `getNotifications()` came back empty in about one run in ten (#1054).
  const [worker] = context.serviceWorkers()
  await worker!.evaluate(() => {
    const scope = self as unknown as {
      registration: ServiceWorkerRegistration
      shown: { title: string; options: NotificationOptions }[]
    }
    const show = scope.registration.showNotification.bind(scope.registration)
    scope.shown = []
    scope.registration.showNotification = (title, options = {}) => {
      scope.shown.push({ title, options })
      return show(title, options)
    }
  })
  const tag = `reminder:${session}`
  await devtools.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await registered,
    data: JSON.stringify({
      title: `Como foi o filme, ${name}?`,
      body: 'Dá a nota em 1 toque',
      url: link,
      tag,
    }),
  })

  const shown = () =>
    worker!.evaluate(() =>
      (
        self as unknown as {
          shown: { title: string; options: NotificationOptions }[]
        }
      ).shown.map(({ title, options }) => ({
        title,
        body: options.body,
        tag: options.tag,
        data: options.data as unknown,
      })),
    )
  await expect.poll(shown).toEqual([
    {
      title: `Como foi o filme, ${name}?`,
      body: 'Dá a nota em 1 toque',
      tag,
      data: { url: link },
    },
  ])

  // Chrome has no click on a notification for the protocol: the worker
  // gets the event its click would, on the Aviso it showed.
  const closed = await worker!.evaluate(() => {
    const scope = self as unknown as {
      shown: { title: string; options: NotificationOptions }[]
      dispatchEvent: (event: Event) => boolean
      ExtendableEvent: new (type: string) => Event
    }
    const [{ title, options }] = scope.shown as [
      { title: string; options: NotificationOptions },
    ]
    let closed = false
    const click = new scope.ExtendableEvent('notificationclick')
    Object.defineProperty(click, 'notification', {
      value: { title, ...options, close: () => (closed = true) },
    })
    scope.dispatchEvent(click)
    return closed
  })
  expect(closed).toBe(true)

  await expect(page).toHaveURL(link)
  await expect(
    page.getByRole('heading', {
      name: new RegExp(`^Como foi .+, ${name}\\?$`, 'u'),
    }),
  ).toBeVisible()
})

// The Session link (#583): a Presente without a login opts in for herself
// after sending her Votos; the write signs as the Session's Dono.

/** Opens a Session of one film as Bruno with `person`; its shared link.
 * Bruno has said yes to it, so Hoje é este comes out once `person`
 * sends her Votos: the offer waits for it (#967). */
async function sharedLink(page: Page, person: string) {
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono', person], count: 1 }), {
      owner: 'bruno',
    }),
  )
  await engineRun((engine) =>
    engine.run(
      castVotes({
        session: opened.session.id,
        person: 'bruno',
        version: 1,
        votes: opened.films.map((f) => ({ film: f.id, vote: 'yes' as const })),
      }),
    ),
  )
  await page.goto(`/sessoes/${opened.session.id}`)
  return new URL(await sessionLinkOn(page))
}

test('a Presente opts in to the Lembrete from the Session link', async ({
  page,
  browser,
}, info) => {
  // Her own guest and endpoint: two runs of the test at once would store
  // each other's (#1054).
  const { person, name } = await ownPerson(
    info.project.name === 'desktop' ? 'Visita' : 'Conviva',
  )
  const endpoint = localPushEndpoint(`link-${person}`)
  const stored = async (slug: string) =>
    (await engineRun((engine) => engine.run(pushSubscriptions(slug)))).map(
      (s) => s.endpoint,
    )
  await loginAsBruno(page)
  const link = await sharedLink(page, person)
  const other = await sharedLink(page, 'teo')

  const guest = await browser.newContext()
  try {
    await guest.grantPermissions(['notifications'])
    const participant = await guest.newPage()
    await participant.addInitScript(stubPushManager, subscriptionAt(endpoint))
    await participant.goto(link.href)
    await participant.getByRole('link', { name, exact: true }).click()
    await participant.getByRole('link', { name: 'Votar nos filmes' }).click()
    await pastTutorial(participant)
    const yes = participant.getByRole('button', { name: 'Sim', exact: true })
    // A tap before the deck hydrates does nothing: tap until it counts.
    await expect(async () => {
      if (await yes.isVisible()) await yes.click()
      await expect(
        participant.getByRole('button', { name: 'Enviar votos' }),
      ).toBeVisible({ timeout: 1000 })
    }).toPass()
    await participant.getByRole('button', { name: 'Enviar votos' }).click()

    const offer = participant.getByRole('complementary', {
      name: 'Quer um lembrete amanhã pra dar a nota?',
    })
    await offer.getByRole('button', { name: 'Quero' }).click()
    await expect(offer.getByRole('status')).toHaveText(
      'Pronto: amanhã chega o lembrete neste aparelho.',
    )
    expect(await stored(person)).toEqual([endpoint])
    await snap(participant, info, 'link-lembrete-ligado', offer)

    // Once hers, the film list asks no more; her Votos are in (#1355).
    await participant.goto(`${link.pathname}${link.search}&presente=${person}`)
    await expect(
      participant.getByRole('heading', { name: 'Votos enviados' }),
    ).toBeVisible()
    await expect(offer).toHaveCount(0)

    // Another Session's link cannot subscribe her: she is not among its
    // Presentes.
    const refused = await participant.evaluate(
      async ({ sessao, chave, presente, subscription }) =>
        (
          await fetch('/participar/avisos', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              sessao,
              chave,
              presente,
              action: 'subscribe',
              subscription,
            }),
          })
        ).status,
      {
        sessao: other.searchParams.get('sessao'),
        chave: other.searchParams.get('chave'),
        presente: person,
        subscription: subscriptionAt(localPushEndpoint('other')),
      },
    )
    expect(refused).toBe(404)
    expect(await stored(person)).toEqual([endpoint])
  } finally {
    await guest.close()
  }
})
