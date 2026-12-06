// "Avisos neste aparelho" on Meu gosto (#582) over the build, on the
// fixture copy: with the notifications permission granted and a stubbed
// `pushManager`, the switch stores this browser's Inscrição de aviso for
// the logged-in Pessoa, and turning it off removes it. The server of the
// e2e has no VAPID key, so the page gets a stand-in one. Each project has
// its own Dono, on the same copy. Then the service worker's side (#584): a
// push delivered through the DevTools protocol shows the Aviso, and its
// click opens the Como foi page.

import {
  confirmTonight,
  pushSubscriptions,
  recommendSession,
  sessionTonight,
} from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  section,
  snap,
  test,
} from './support'

/** A `pushManager` that subscribes without a push service. */
function stubPushManager(endpoint: string) {
  let subscribed = false
  const subscription = {
    endpoint,
    toJSON: () => ({
      endpoint,
      keys: { p256dh: 'BStubKey', auth: 'stubAuth' },
    }),
    unsubscribe: async () => {
      subscribed = false
      return true
    },
  }
  const pushManager = {
    getSubscription: async () => (subscribed ? subscription : null),
    subscribe: async () => {
      subscribed = true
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
  const [person, email] =
    info.project.name === 'desktop'
      ? ['bruno', 'bruno@example.org']
      : ['vera', 'vera@example.org']
  const endpoint = `https://push.example/${info.project.name}`
  await context.grantPermissions(['notifications'])
  await page.addInitScript(stubPushManager, endpoint)
  await page.route('**/avisos/chave', (route) =>
    route.fulfill({ json: { publicKey: 'BAEC' } }),
  )
  const stored = async () =>
    (await engineRun((engine) => engine.run(pushSubscriptions(person)))).map(
      (s) => s.endpoint,
    )

  await loginAs(page, email)
  await page.goto('/meu-gosto')
  const avisos = section(page, 'Avisos neste aparelho')
  const toggle = avisos.getByRole('switch', {
    name: 'Receber avisos neste aparelho',
  })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(avisos.getByText(/\(este aparelho\)$/u)).toBeVisible()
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
  await page.getByRole('button', { name: `Copiar link de ${name}` }).click()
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
    page.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map(
        (n) => ({ title: n.title, body: n.body, tag: n.tag }),
      ),
    )
  await expect.poll(shown).toEqual([
    {
      title: `Como foi o filme, ${name}?`,
      body: 'Dá a nota em 1 toque',
      tag,
    },
  ])

  // Chrome has no click on a notification for the protocol: the worker
  // gets the event its click would.
  const [worker] = context.serviceWorkers()
  await worker!.evaluate(async () => {
    const scope = self as unknown as {
      registration: ServiceWorkerRegistration
      dispatchEvent: (event: Event) => boolean
      NotificationEvent: new (
        type: string,
        init: { notification: Notification },
      ) => Event
    }
    const [notification] = await scope.registration.getNotifications()
    scope.dispatchEvent(
      new scope.NotificationEvent('notificationclick', {
        notification: notification!,
      }),
    )
  })

  await expect(page).toHaveURL(link)
  await expect(
    page.getByRole('heading', {
      name: new RegExp(`^Como foi .+, ${name}\\?$`, 'u'),
    }),
  ).toBeVisible()
  expect(await shown()).toEqual([])
})
