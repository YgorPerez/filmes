// The daily sender's push (#584): each due Aviso goes to her browsers as a
// web push through an injected fetch, with the address it opens; a 410
// drops the browser, and a second run that day sends nothing.

import {
  createDecipheriv,
  createECDH,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from 'node:crypto'
import { join } from 'node:path'
import {
  confirmTonight,
  editSessionAttendees,
  makeEngine,
  pushSubscriptions,
  recommendSession,
  sendDueNotifications,
  subscribePush,
  type Engine,
} from '@filmes/engine'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { quickReactionPath } from '#/content/quick-reaction-address'
import { filmPath } from '#/content/releases-address'
import { feedbackPath } from '#/content/session-paths'
import { sessionLinkPath } from '#/content/session-link-address'
import {
  inviteAttendees,
  notificationSender,
  startNotificationSender,
} from './notifications'

const ORIGIN = 'https://cinema.example'

/** A VAPID key made for the test, never a real one. */
const vapidKey = () =>
  generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    .privateKey.export({ format: 'der', type: 'pkcs8' })
    .toString('base64')

/** A browser: its Inscrição, and how it reads a message for it. */
function browser(endpoint: string) {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = randomBytes(16)
  const hkdf = (salt: Buffer, ikm: Buffer, info: string | Buffer, n: number) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, info, n))
  /** RFC 8291 from the browser's side. */
  const read = (body: Uint8Array) => {
    const all = Buffer.from(body)
    const salt = all.subarray(0, 16)
    const sender = all.subarray(21, 21 + all[20]!)
    const record = all.subarray(21 + all[20]!)
    const info = Buffer.concat([
      Buffer.from('WebPush: info\0'),
      ecdh.getPublicKey(),
      sender,
    ])
    const ikm = hkdf(auth, ecdh.computeSecret(sender), info, 32)
    const decipher = createDecipheriv(
      'aes-128-gcm',
      hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16),
      hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12),
    )
    decipher.setAuthTag(record.subarray(-16))
    const plain = Buffer.concat([
      decipher.update(record.subarray(0, -16)),
      decipher.final(),
    ])
    return JSON.parse(plain.subarray(0, -1).toString()) as Record<
      string,
      string
    >
  }
  return {
    subscription: {
      endpoint,
      keys: {
        p256dh: ecdh.getPublicKey().toString('base64url'),
        auth: auth.toString('base64url'),
      },
      device: 'Chrome no Android',
    },
    read,
  }
}

/** A push service: 201, or the status listed for the endpoint. */
function pushService(statuses: Record<string, number> = {}) {
  const posts: { endpoint: string; body: Uint8Array }[] = []
  const fetch = (endpoint: string, init?: RequestInit) => {
    posts.push({ endpoint, body: init?.body as Uint8Array })
    return Promise.resolve(
      new Response(null, { status: statuses[endpoint] ?? 201 }),
    )
  }
  return { posts, fetch: fetch as typeof globalThis.fetch }
}

/** Bruno's Session with Iara and Teo, tonight's film confirmed on the 19th:
 * on the 20th each is due a Lembrete. */
async function dueSession(fixture: Fixture) {
  const on19 = { FILMES_HOJE: '2026-11-19' }
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara', 'teo'], count: 2 }),
    on19,
  )
  await fixture.ok(
    confirmTonight({ session: out.session.id, film: out.films[0]!.id }),
    on19,
    { owner: 'bruno' },
  )
  return out.session.id
}

test('each due Presente’s browser gets one push that opens her Como foi page', async () => {
  const fixture = useFixture()
  const session = await dueSession(fixture)
  const bruno = browser('https://push.example/bruno')
  const iara = browser('https://push.example/iara')
  const gone = browser('https://push.example/old')
  await fixture.ok(subscribePush('bruno', bruno.subscription))
  await fixture.ok(subscribePush('iara', gone.subscription))
  await fixture.ok(subscribePush('iara', iara.subscription))
  const service = pushService({ [gone.subscription.endpoint]: 410 })
  const engine = makeEngine(fixture.vars)
  const send = notificationSender({
    engine,
    database: join(fixture.root, 'auth.sqlite'),
    env: { FILMES_VAPID_CHAVE: vapidKey(), APP_ORIGIN: ORIGIN },
    fetch: service.fetch,
  })

  try {
    const run = await engine.run(sendDueNotifications(send))
    expect(run).toMatchObject({
      exitCode: 0,
      output: { sent: 2, dropped: 1, failed: 0 },
    })
    // Teo has no browser: no push.
    expect(service.posts.map((p) => p.endpoint)).toEqual([
      'https://push.example/bruno',
      'https://push.example/old',
      'https://push.example/iara',
    ])
    const message = iara.read(service.posts[2]!.body)
    expect(message).toMatchObject({
      title: expect.stringMatching(/^Como foi .+\?$/u),
      body: 'Dá a nota em 1 toque',
      tag: `reminder:${session}`,
    })
    const url = new URL(message['url']!)
    expect(url.origin).toBe(ORIGIN)
    expect(url.pathname).toBe(quickReactionPath(session, 'iara'))
    expect(url.searchParams.get('chave')).toMatch(/^20261120\./u)
    expect(new URL(bruno.read(service.posts[0]!.body)['url']!).pathname).toBe(
      quickReactionPath(session, 'bruno'),
    )
    const left = await engine.run(pushSubscriptions('iara'))
    expect(left.exitCode === 0 && left.output.map((s) => s.endpoint)).toEqual([
      'https://push.example/iara',
    ])

    service.posts.length = 0
    expect(await engine.run(sendDueNotifications(send))).toEqual({
      exitCode: 0,
      output: null,
    })
    expect(service.posts).toEqual([])
  } finally {
    await engine.dispose()
  }
})

test('a Session without a film sends its Dono to Contar como foi', async () => {
  const fixture = useFixture()
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'], count: 2 }),
    { FILMES_HOJE: '2026-11-19' },
  )
  const bruno = browser('https://push.example/bruno')
  await fixture.ok(subscribePush('bruno', bruno.subscription))
  const service = pushService()
  const engine = makeEngine(fixture.vars)
  const send = notificationSender({
    engine,
    database: join(fixture.root, 'auth.sqlite'),
    env: { FILMES_VAPID_CHAVE: vapidKey(), APP_ORIGIN: ORIGIN },
    fetch: service.fetch,
  })

  try {
    await engine.run(sendDueNotifications(send))
    expect(bruno.read(service.posts[0]!.body)).toEqual({
      title: 'O que vocês viram ontem?',
      body: 'Conte como foi a Sessão',
      url: `${ORIGIN}${feedbackPath(session.id)}`,
      tag: `reminder:${session.id}`,
    })
  } finally {
    await engine.dispose()
  }
})

test('without the site’s origin no push goes out, and the Aviso counts as failed', async () => {
  const fixture = useFixture()
  await dueSession(fixture)
  const bruno = browser('https://push.example/bruno')
  await fixture.ok(subscribePush('bruno', bruno.subscription))
  const service = pushService()
  const engine = makeEngine(fixture.vars)
  const send = notificationSender({
    engine,
    database: join(fixture.root, 'auth.sqlite'),
    env: { FILMES_VAPID_CHAVE: vapidKey() },
    fetch: service.fetch,
  })

  try {
    expect(await engine.run(sendDueNotifications(send))).toMatchObject({
      exitCode: 0,
      output: { sent: 0, dropped: 0, failed: 1 },
    })
    expect(service.posts).toEqual([])
  } finally {
    await engine.dispose()
  }
})

test('the sender stays off without the VAPID key or the origin, and starts once with both', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  /** An engine whose schedule ends at once, failed. */
  type Failed = {
    exitCode: 1
    output: { error: { code: string; message: string } }
  }
  const run = vi.fn<() => Promise<Failed>>(async () => ({
    exitCode: 1,
    output: { error: { code: 'internal', message: 'sem banco' } },
  }))
  const engine = { run } as unknown as Engine

  try {
    startNotificationSender(engine, { APP_ORIGIN: ORIGIN })
    startNotificationSender(engine, { FILMES_VAPID_CHAVE: vapidKey() })
    expect(run).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith(
      'notifications: no VAPID key or APP_ORIGIN, sender off',
    )

    const both = { FILMES_VAPID_CHAVE: vapidKey(), APP_ORIGIN: ORIGIN }
    startNotificationSender(engine, both)
    startNotificationSender(engine, both)
    // The server's own start (the process's engine and env) finds it running.
    startNotificationSender()
    expect(run).toHaveBeenCalledTimes(1)
    // The sender's own handler was attached first, so it has run by now.
    await run.mock.results[0]?.value
    expect(error).toHaveBeenCalledWith('engine: internal: sem banco')
  } finally {
    log.mockRestore()
    error.mockRestore()
  }
})

// The Convite (#585): a Session's new Presentes get one push at once, to
// the Session link with her chosen.

test('opening a Session invites the other Presentes, adding one invites her, a redo no one', async () => {
  const fixture = useFixture()
  const iara = browser('https://push.example/iara')
  const vera = browser('https://push.example/vera')
  await fixture.ok(subscribePush('iara', iara.subscription))
  await fixture.ok(subscribePush('vera', vera.subscription))
  const service = pushService()
  const engine = makeEngine(fixture.vars)
  const env = {
    FILMES_VAPID_CHAVE: vapidKey(),
    APP_ORIGIN: ORIGIN,
    AUTH_DATABASE_PATH: join(fixture.root, 'auth.sqlite'),
  }
  const invite = (session: string) =>
    inviteAttendees(session, 'bruno', engine, env, service.fetch)

  try {
    // Teo has no browser: one POST, Iara's.
    const opened = await engine.run(
      recommendSession({ attendees: ['dono', 'iara', 'teo'], count: 2 }),
      { owner: 'bruno' },
    )
    if (opened.exitCode !== 0) throw new Error('not opened')
    const session = opened.output.session.id
    await invite(session)
    expect(service.posts.map((p) => p.endpoint)).toEqual([
      'https://push.example/iara',
    ])
    const message = iara.read(service.posts[0]!.body)
    expect(message).toMatchObject({
      title: 'Bruno abriu uma Sessão com você',
      body: 'Vote nos filmes de hoje',
      tag: `invite:${session}`,
    })
    const url = new URL(message['url']!)
    expect(url.origin).toBe(ORIGIN)
    expect(url.searchParams.get('presente')).toBe('iara')
    expect(`${url.pathname}${url.search}`).toBe(
      sessionLinkPath(session, url.searchParams.get('chave')!, 'iara'),
    )

    const edited = await engine.run(
      editSessionAttendees(session, ['bruno', 'iara', 'teo', 'vera']),
      { owner: 'bruno' },
    )
    expect(edited.exitCode).toBe(0)
    await invite(session)
    expect(service.posts.map((p) => p.endpoint)).toEqual([
      'https://push.example/iara',
      'https://push.example/vera',
    ])

    const redone = await engine.run(
      recommendSession({
        attendees: ['bruno', 'iara', 'teo', 'vera'],
        session,
      }),
      { owner: 'bruno' },
    )
    expect(redone.exitCode).toBe(0)
    await invite(session)
    expect(service.posts).toHaveLength(2)
  } finally {
    await engine.dispose()
  }
})

test('without the VAPID key no Convite goes, and an engine that fails is logged', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  type Failed = {
    exitCode: 1
    output: { error: { code: string; message: string } }
  }
  const run = vi.fn<() => Promise<Failed>>(async () => ({
    exitCode: 1,
    output: { error: { code: 'internal', message: 'sem banco' } },
  }))
  const engine = { run } as unknown as Engine

  try {
    await inviteAttendees('s', 'bruno', engine, { APP_ORIGIN: ORIGIN })
    // The process's own engine and env: no key in the tests.
    await inviteAttendees('s', 'bruno')
    expect(run).not.toHaveBeenCalled()

    await inviteAttendees('s', 'bruno', engine, {
      FILMES_VAPID_CHAVE: vapidKey(),
      APP_ORIGIN: ORIGIN,
    })
    expect(error).toHaveBeenCalledWith('engine: internal: sem banco')
  } finally {
    error.mockRestore()
  }
})

test('a Chegou opens the film’s page (#657)', async () => {
  const fixture = useFixture()
  const iara = browser('https://push.example/iara')
  const service = pushService()
  const engine = makeEngine(fixture.vars)
  const send = notificationSender({
    engine,
    database: join(fixture.root, 'auth.sqlite'),
    env: { FILMES_VAPID_CHAVE: vapidKey(), APP_ORIGIN: ORIGIN },
    fetch: service.fetch,
  })

  try {
    const outcome = await send(
      {
        kind: 'arrival',
        session: null,
        film: 'tt9000105',
        person: 'iara',
        title: 'Sal e Ferrugem chegou na Netflix',
        body: 'Está na sua lista',
        target: 'film',
        tag: 'arrival:casa-do-bruno:tt9000105',
      },
      { ...iara.subscription, created_on: '2026-11-20', kinds: null },
    )

    expect(outcome).toBe('sent')
    expect(iara.read(service.posts[0]!.body)).toEqual({
      title: 'Sal e Ferrugem chegou na Netflix',
      body: 'Está na sua lista',
      url: `${ORIGIN}${filmPath('tt9000105')}`,
      tag: 'arrival:casa-do-bruno:tt9000105',
    })
  } finally {
    await engine.dispose()
  }
})

test('without the site’s origin an Aviso has no address and fails', async () => {
  const fixture = useFixture()
  const service = pushService()
  const engine = makeEngine(fixture.vars)
  const send = notificationSender({
    engine,
    database: join(fixture.root, 'auth.sqlite'),
    env: { FILMES_VAPID_CHAVE: vapidKey() },
    fetch: service.fetch,
  })

  try {
    expect(
      await send(
        {
          kind: 'arrival',
          session: null,
          film: 'tt9000105',
          person: 'iara',
          title: 'Sal e Ferrugem chegou na Netflix',
          body: 'Está na sua lista',
          target: 'film',
          tag: 'arrival:casa-do-bruno:tt9000105',
        },
        {
          ...browser('https://push.example/iara').subscription,
          created_on: '2026-11-20',
          kinds: null,
        },
      ),
    ).toBe('failed')
    expect(service.posts).toEqual([])
  } finally {
    await engine.dispose()
  }
})
