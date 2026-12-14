import { Effect, Fiber, Queue } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, test } from 'vite-plus/test'
import {
  confirmTonight,
  dueNotifications,
  lastNotificationRun,
  notificationDelay,
  notificationSchedule,
  pushSubscriptions,
  recommendSession,
  sendDueNotifications,
  setPushKinds,
  subscribePush,
  type Notification,
  type NotificationRun,
  type NotificationSend,
  type PushOutcome,
  type PushSubscription,
  deleteHousehold,
  importImdb,
  renameHousehold,
  setHouseholdServices,
  editSessionAttendees,
  recordFeedback,
  sendSessionInvites,
  deleteSession,
  markNotified,
  deviceLabel,
  dropPushSubscription,
  takesKind,
  unsubscribePush,
  type NewPushSubscription,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordingsCopy } from '../sources/support.ts'

const ON = (date: string) => ({ FILMES_HOJE: date })

const device = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: `${endpoint}-key`, auth: `${endpoint}-auth` },
  device: 'Chrome no Android',
})

const pushService = (answers: Record<string, PushOutcome> = {}) => {
  const got: Array<{ notification: Notification; endpoint: string }> = []
  const send: NotificationSend = (notification, subscription) => {
    got.push({ notification, endpoint: subscription.endpoint })
    return Promise.resolve(answers[subscription.endpoint] ?? 'sent')
  }
  return { got, send }
}

// Daily

// The daily sender (#584, map #457): at 12:00 in São Paulo, and once at
// start-up when today's run is missing, every Aviso kind's due list goes to
// the Inscrições de aviso of each Pessoa that take the kind, marked before
// it is sent.

/** A Session of Bruno, Iara and Teo with tonight's film confirmed on the
 * 19th: on the 20th, each of the three is due a Lembrete. */
const sessionDueOn20 = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara', 'teo'] }),
    ON('2026-11-19'),
  )
  await fixture.ok(
    confirmTonight({ session: out.session.id, film: out.films[0]!.id }),
    ON('2026-11-19'),
    { owner: 'bruno' },
  )
  return out.session.id
}

/** A push service that answers by endpoint (sent unless listed), and the
 * pushes it got. */

const SAO_PAULO_NOON = Date.parse('2026-11-20T12:00:00-03:00')

describe('notificationDelay', () => {
  test('waits for the next 12:00 in São Paulo', () => {
    const hour = 60 * 60 * 1000
    expect(notificationDelay(SAO_PAULO_NOON - hour)).toBe(hour)
    expect(notificationDelay(SAO_PAULO_NOON)).toBe(24 * hour)
    expect(notificationDelay(SAO_PAULO_NOON + hour)).toBe(23 * hour)
  })
})

// the daily sender:
test('at 12:00 each due Presente with a browser gets one push, once a day', async () => {
  const fixture = useFixture()
  const session = await sessionDueOn20(fixture)
  await fixture.ok(subscribePush('bruno', device('https://push/bruno')))
  await fixture.ok(subscribePush('iara', device('https://push/iara')))
  const service = pushService()

  const runs = await fixture.ok(
    Effect.gen(function* () {
      yield* TestClock.setTime(SAO_PAULO_NOON - 60 * 60 * 1000)
      const reported = yield* Queue.unbounded<NotificationRun | null>()
      const fiber = yield* Effect.forkChild(
        notificationSchedule(service.send, (run) =>
          Queue.offerUnsafe(reported, run),
        ),
      )
      yield* TestClock.adjust('59 minutes')
      const early = service.got.length
      yield* TestClock.adjust('1 minute')
      const first = yield* Queue.take(reported)
      // The next noon is the same day for the pinned Hoje: nothing again.
      yield* TestClock.adjust('24 hours')
      const second = yield* Queue.take(reported)
      yield* Fiber.interrupt(fiber)
      return { early, first, second }
    }).pipe(Effect.provide(TestClock.layer())),
  )

  expect(runs.early).toBe(0)
  expect(service.got.map((p) => [p.notification.person, p.endpoint])).toEqual([
    ['bruno', 'https://push/bruno'],
    ['iara', 'https://push/iara'],
  ])
  expect(service.got[0]!.notification).toMatchObject({
    kind: 'reminder',
    session,
    target: 'quickReaction',
    tag: `reminder:${session}`,
  })
  expect(runs.first).toMatchObject({
    date: '2026-11-20',
    sent: 2,
    dropped: 0,
    failed: 0,
  })
  expect(runs.second).toBeNull()
  // Teo, with no browser, is still due: a browser he adds may get it.
  expect(
    (await fixture.ok(dueNotifications('reminder'))).map((n) => n.person),
  ).toEqual(['teo'])
})

test('at start-up after 12:00, today’s missing run goes at once', async () => {
  const fixture = useFixture()
  await sessionDueOn20(fixture)
  await fixture.ok(subscribePush('iara', device('https://push/iara')))
  const service = pushService()

  const first = await fixture.ok(
    Effect.gen(function* () {
      yield* TestClock.setTime(SAO_PAULO_NOON + 3 * 60 * 60 * 1000)
      const reported = yield* Queue.unbounded<NotificationRun | null>()
      const fiber = yield* Effect.forkChild(
        notificationSchedule(service.send, (run) =>
          Queue.offerUnsafe(reported, run),
        ),
      )
      const run = yield* Queue.take(reported)
      yield* Fiber.interrupt(fiber)
      return run
    }).pipe(Effect.provide(TestClock.layer())),
  )

  expect(first).toMatchObject({ sent: 1 })
  expect(service.got.map((p) => p.notification.person)).toEqual(['iara'])
})

test('a gone browser is dropped, and a failed push waits for tomorrow', async () => {
  const fixture = useFixture()
  await sessionDueOn20(fixture)
  await fixture.ok(subscribePush('bruno', device('https://push/old')))
  await fixture.ok(subscribePush('bruno', device('https://push/new')))
  await fixture.ok(subscribePush('iara', device('https://push/iara')))
  const service = pushService({
    'https://push/old': 'gone',
    'https://push/iara': 'failed',
  })

  const run = await fixture.ok(sendDueNotifications(service.send))

  expect(run).toMatchObject({ sent: 1, dropped: 1, failed: 1 })
  expect(
    (await fixture.ok(pushSubscriptions('bruno'))).map(
      (s: PushSubscription) => s.endpoint,
    ),
  ).toEqual(['https://push/new'])
  expect(await fixture.ok(lastNotificationRun)).toEqual(run)
  // The same day, nothing more; the next day, Iara again (Teo has no
  // browser), Bruno not.
  expect(await fixture.ok(sendDueNotifications(service.send))).toBeNull()
  service.got.length = 0
  await fixture.ok(sendDueNotifications(service.send), ON('2026-11-21'))
  expect(service.got.map((p) => p.notification.person)).toEqual(['iara'])
})

test('a browser that refuses the kind gets nothing', async () => {
  const fixture = useFixture()
  await sessionDueOn20(fixture)
  await fixture.ok(subscribePush('iara', device('https://push/iara')))
  await fixture.ok(setPushKinds('iara', 'https://push/iara', []))
  const service = pushService()

  const run = await fixture.ok(sendDueNotifications(service.send))

  expect(service.got).toEqual([])
  expect(run).toMatchObject({ sent: 0, dropped: 0, failed: 0 })
})

test('no run yet', async () => {
  const fixture = useFixture()
  expect(await fixture.ok(lastNotificationRun)).toBeNull()
})

// Arrival

// The Chegou [arrival] Aviso (#657, map #461): once a day, the films on the
// current Watchlists of a Casa's members are checked against the Brazilian
// offers; a film that was not on the Casa's services at its last check
// and now is gives each member one Aviso, once per film and Casa, ever.

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const CASA = 'casa-do-bruno'
const SAL = 'tt9000105'

/** Sal e Ferrugem's Brazilian offers, as TMDB would answer. */
const offers = (recordings: string, br: Record<string, unknown> | null) =>
  writeFileSync(
    join(recordings, 'tmdb', 'provedores-9105-BR.json'),
    JSON.stringify({ id: 9105, results: br === null ? {} : { BR: br } }),
  )

const NETFLIX = {
  link: 'https://www.themoviedb.org/movie/9105/watch?locale=BR',
  flatrate: [
    {
      logo_path: '/nEtFlIx.jpg',
      provider_id: 8,
      provider_name: 'Netflix',
      display_priority: 1,
    },
  ],
}
const RENT_ONLY = {
  link: 'https://www.themoviedb.org/movie/9105/watch?locale=BR',
  rent: [
    {
      logo_path: '/aPpLe.jpg',
      provider_id: 2,
      provider_name: 'Apple TV',
      display_priority: 4,
    },
  ],
}

const onWatchlist = (fixture: Fixture, person: string, film: string) =>
  fixture.ok(
    importImdb({
      person,
      original: 'WATCHLIST.csv',
      content: new TextEncoder().encode(
        `Position,Const,Created,Title\n1,${film},2026-10-01,Filme\n`,
      ),
      author: AUTHOR,
    }),
  )

/** Casa do Bruno (Bruno, Iara, Teo) with Netflix; Iara wants Sal e
 * Ferrugem, which is only for rent. */
const setUp = async (fixture: Fixture) => {
  const recordings = recordingsCopy(fixture)
  const tmdb = (date: string) => ({
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: recordings,
    FILMES_HOJE: date,
  })
  offers(recordings, RENT_ONLY)
  await fixture.ok(
    setHouseholdServices({ household: CASA, services: [8] }),
    tmdb('2026-11-20'),
    { owner: 'bruno' },
  )
  await onWatchlist(fixture, 'iara', SAL)
  const arrivals = async (date: string) =>
    fixture.ok(dueNotifications('arrival'), tmdb(date))
  return { recordings, tmdb, arrivals }
}

describe('the Chegou Aviso', () => {
  test('the first check records; the film on a service later gives one Aviso per member; then none', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)

    expect(await arrivals('2026-11-20')).toEqual([])

    // Past the 7 days of the offers' cache, Netflix has it.
    offers(recordings, NETFLIX)
    const due = await arrivals('2026-11-28')
    expect(due.map((n) => n.person).toSorted()).toEqual([
      'bruno',
      'iara',
      'teo',
    ])
    const iara = due.find((n) => n.person === 'iara')
    expect(iara).toEqual({
      kind: 'arrival',
      session: null,
      film: SAL,
      person: 'iara',
      title: 'Sal e Ferrugem chegou na Netflix',
      body: 'Está na sua lista',
      target: 'film',
      tag: `arrival:${CASA}:${SAL}`,
    })
    expect(due.find((n) => n.person === 'bruno')?.body).toBe(
      'Está na lista de Iara',
    )

    expect(await arrivals('2026-12-06')).toEqual([])
  })

  test('the body says whose list it is on, as each member reads it', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    await onWatchlist(fixture, 'teo', SAL)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)

    const due = await arrivals('2026-11-28')

    expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
      bruno: 'Está na lista de Iara e Teo',
      iara: 'Está na sua lista e na de Teo',
      teo: 'Está na sua lista e na de Iara',
    })
  })

  test('a Casa reads its service by all its TMDB ids (#1696)', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938); the Casa stored that id.
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [1796] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )

    expect(await arrivals('2026-11-20')).toEqual([])
    offers(recordings, NETFLIX)
    const due = await arrivals('2026-11-28')

    expect(due.map((n) => n.title)).toContain(
      'Sal e Ferrugem chegou na Netflix',
    )
  })

  test('a film already on the service under its other TMDB id has not arrived (#1696)', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    const netflixAs = (id: number) => ({
      ...NETFLIX,
      flatrate: NETFLIX.flatrate.map((o) => ({ ...o, provider_id: id })),
    })

    offers(recordings, netflixAs(1796))
    expect(await arrivals('2026-11-20')).toEqual([])
    offers(recordings, netflixAs(8))

    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('a film on the service at its first check gives no Aviso', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    offers(recordings, NETFLIX)

    expect(await arrivals('2026-11-20')).toEqual([])
    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('a service the Casa takes on does not tell of the films already on it', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )
    offers(recordings, NETFLIX)
    await arrivals('2026-11-20')
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307, 8] }),
      tmdb('2026-11-28'),
      { owner: 'bruno' },
    )

    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('once per film and Casa, ever: leaving the service and coming back gives none', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    expect(await arrivals('2026-11-28')).toHaveLength(3)

    offers(recordings, RENT_ONLY)
    expect(await arrivals('2026-12-06')).toEqual([])
    offers(recordings, NETFLIX)
    expect(await arrivals('2026-12-14')).toEqual([])
  })

  test('a Casa with no services checks nothing', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [8] }),
      tmdb('2026-11-28'),
      { owner: 'bruno' },
    )

    // Never checked while the Casa had no services: this is the first.
    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('without the TMDB key nothing is checked', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    expect(
      await fixture.ok(dueNotifications('arrival'), {
        FILMES_TMDB_CHAVE: undefined,
        FILMES_HOJE: '2026-11-20',
      }),
    ).toEqual([])
    offers(recordings, NETFLIX)

    // So the check of the 28th is still the first.
    expect(await arrivals('2026-11-28')).toEqual([])
  })

  test('at most `[watch_providers] reach` films a Casa a day, the oldest check first', async () => {
    const fixture = useFixture()
    const { arrivals } = await setUp(fixture)
    const weights = join(fixture.config, 'weights.toml')
    writeFileSync(
      weights,
      readFileSync(weights, 'utf8').replace(
        /(\[watch_providers\][^[]*?reach = )\d+/,
        '$11',
      ),
    )
    await onWatchlist(fixture, 'teo', 'tt9000104')
    const checks = () =>
      JSON.parse(fixture.docs.read(`household-offers/${CASA}.json`)) as Record<
        string,
        { checked: string }
      >

    await arrivals('2026-11-20')
    expect(checks()).toEqual({
      tt9000104: { checked: '2026-11-20', services: [8, 167, 300] },
    })
    await arrivals('2026-11-21')
    expect(checks()[SAL]).toEqual({ checked: '2026-11-21', services: [] })
    await arrivals('2026-11-22')
    expect(checks()['tt9000104']?.checked).toBe('2026-11-22')
    expect(checks()[SAL]?.checked).toBe('2026-11-21')
  })

  test('a Casa keeps what it was told through its edits; deleting it deletes the checks', async () => {
    const fixture = useFixture()
    const { recordings, arrivals } = await setUp(fixture)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    await arrivals('2026-11-28')
    const casa = `households/${CASA}.md`
    const checks = `household-offers/${CASA}.json`

    await fixture.ok(
      renameHousehold({ household: CASA, name: 'Casa do Bruno e da Iara' }),
      {},
      { owner: 'bruno' },
    )
    expect(fixture.docs.read(casa)).toContain(
      'arrivals: {tt9000105: 2026-11-28}\n',
    )
    expect(fixture.docs.exists(checks)).toBe(true)

    await fixture.ok(
      deleteHousehold({ household: CASA }),
      {},
      {
        owner: 'bruno',
      },
    )
    expect(fixture.docs.exists(checks)).toBe(false)
  })

  test('the daily run pushes it to the browsers that take the kind, and marks no Session', async () => {
    const fixture = useFixture()
    const { recordings, tmdb, arrivals } = await setUp(fixture)
    await arrivals('2026-11-20')
    offers(recordings, NETFLIX)
    await fixture.ok(
      subscribePush('iara', {
        endpoint: 'https://push/iara',
        keys: { p256dh: 'k', auth: 'a' },
        device: 'Chrome no Android',
      }),
    )
    const got: Notification[] = []
    const send: NotificationSend = (notification) => {
      got.push(notification)
      return Promise.resolve('sent')
    }

    const run = await fixture.ok(sendDueNotifications(send), tmdb('2026-11-28'))

    expect(run?.sent).toBe(1)
    expect(got.map((n) => [n.kind, n.person, n.title])).toEqual([
      ['arrival', 'iara', 'Sal e Ferrugem chegou na Netflix'],
    ])
  })
})

// Invite

// The Convite [invite] (#585, map #457): when a Dono opens a Session, or
// adds Presentes by Editar Presentes, each new Presente but the Dono who
// acts gets one push at once, to the Session link with her chosen.

const subscribeAll = async (fixture: Fixture, people: string[]) => {
  for (const person of people)
    await fixture.ok(subscribePush(person, device(`https://push/${person}`)))
}

const open = async (fixture: Fixture, attendees: string[]) =>
  (
    await fixture.ok(
      recommendSession({ attendees, count: 2 }),
      {},
      {
        owner: 'bruno',
      },
    )
  ).session.id

const invite = (
  fixture: Fixture,
  session: string,
  send: NotificationSend,
  owner = 'bruno',
) => fixture.ok(sendSessionInvites(session, send), {}, { owner })

// Convite:
test('opening a Session invites each other Presente with a browser, once', async () => {
  const fixture = useFixture()
  await subscribeAll(fixture, ['bruno', 'iara'])
  const session = await open(fixture, ['dono', 'iara', 'teo'])
  const service = pushService()

  expect(await invite(fixture, session, service.send)).toEqual({
    sent: 1,
    dropped: 0,
    failed: 0,
  })
  expect(service.got).toEqual([
    {
      endpoint: 'https://push/iara',
      notification: {
        kind: 'invite',
        session,
        person: 'iara',
        title: 'Bruno abriu uma Sessão com você',
        body: 'Vote nos filmes de hoje',
        target: 'sessionLink',
        tag: `invite:${session}`,
      },
    },
  ])

  // Teo subscribes later: the same call again sends Iara nothing more.
  await subscribeAll(fixture, ['teo'])
  service.got.length = 0
  await invite(fixture, session, service.send)
  expect(service.got.map((g) => g.notification.person)).toEqual(['teo'])
  await invite(fixture, session, service.send)
  expect(service.got).toHaveLength(1)
})

test('Editar Presentes invites only who came in, and a redo invites no one', async () => {
  const fixture = useFixture()
  await subscribeAll(fixture, ['bruno', 'iara', 'teo', 'rosa', 'vera'])
  const session = await open(fixture, ['dono', 'iara'])
  const service = pushService()
  await invite(fixture, session, service.send)
  expect(service.got.map((g) => g.notification.person)).toEqual(['iara'])

  // Vera, a Dono among the Presentes, adds Teo: Teo only, in her name.
  await fixture.ok(
    editSessionAttendees(session, ['dono', 'iara', 'vera']),
    {},
    { owner: 'bruno' },
  )
  await fixture.ok(
    editSessionAttendees(session, ['bruno', 'iara', 'vera', 'teo']),
    {},
    { owner: 'vera' },
  )
  service.got.length = 0
  await invite(fixture, session, service.send, 'vera')
  expect(
    service.got.map((g) => [g.notification.person, g.notification.title]),
  ).toEqual([['teo', 'Vera abriu uma Sessão com você']])

  // A redo with the same Presentes: no one is new.
  await fixture.ok(
    recommendSession({
      attendees: ['bruno', 'iara', 'vera', 'teo'],
      session,
    }),
    {},
    { owner: 'bruno' },
  )
  service.got.length = 0
  await invite(fixture, session, service.send)
  expect(service.got).toEqual([])
})

test('the Dono who opened is never invited, even when another acts', async () => {
  const fixture = useFixture()
  await subscribeAll(fixture, ['bruno', 'vera'])
  const session = await open(fixture, ['dono', 'vera'])
  const service = pushService()

  await invite(fixture, session, service.send, 'vera')
  expect(service.got).toEqual([])
})

test('a push that reached none of her browsers can go again', async () => {
  const fixture = useFixture()
  await subscribeAll(fixture, ['iara'])
  const session = await open(fixture, ['dono', 'iara'])
  const failing = pushService({ 'https://push/iara': 'failed' })

  expect(await invite(fixture, session, failing.send)).toEqual({
    sent: 0,
    dropped: 0,
    failed: 1,
  })
  const service = pushService()
  await invite(fixture, session, service.send)
  expect(service.got).toHaveLength(1)
})

test('with no Dono logged in, the one who opened it names the Convite', async () => {
  const fixture = useFixture()
  await subscribeAll(fixture, ['iara'])
  const session = await open(fixture, ['dono', 'iara'])
  const service = pushService()

  await fixture.ok(sendSessionInvites(session, service.send))
  expect(service.got.map((g) => g.notification.title)).toEqual([
    'Bruno abriu uma Sessão com você',
  ])
})

test('a told Session invites no one', async () => {
  const fixture = useFixture()
  await subscribeAll(fixture, ['iara'])
  const session = await open(fixture, ['dono', 'iara'])
  await fixture.ok(
    recordFeedback({ session, film: 'Pequenos Milagres', ratings: [] }),
  )
  const service = pushService()

  await invite(fixture, session, service.send)
  expect(service.got).toEqual([])
})

test('an unknown Session sends nothing and does not fail', async () => {
  const fixture = useFixture()
  const service = pushService()
  expect(await invite(fixture, 'nao-existe', service.send)).toBeNull()
  expect(service.got).toEqual([])
})

test('the daily run has no invite due', async () => {
  const fixture = useFixture()
  await open(fixture, ['dono', 'iara'])
  expect(await fixture.ok(dueNotifications('invite'))).toEqual([])
})

// Reminder

// The Lembrete [reminder] (#580, map #457): the day after a Session's last
// activity, each Presente without a reaction gets one, once per Session.

const openOn = async (fixture: Fixture, date: string) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
    ON(date),
  )
  return out.session.id
}

const due = (fixture: Fixture, date: string) =>
  fixture.ok(dueNotifications('reminder'), ON(date))

// Lembrete:
test('a Session with no film reminds only its Donos, the next day', async () => {
  const fixture = useFixture()
  const id = await openOn(fixture, '2026-11-19')

  expect(await due(fixture, '2026-11-20')).toEqual([
    {
      kind: 'reminder',
      session: id,
      person: 'bruno',
      title: 'O que vocês viram ontem?',
      body: 'Conte como foi a Sessão',
      target: 'tell',
      tag: `reminder:${id}`,
    },
  ])
})
test('a told Session reminds each Presente without a reaction, with its film', async () => {
  const fixture = useFixture()
  const id = await openOn(fixture, '2026-11-19')
  await fixture.ok(
    recordFeedback({
      session: id,
      film: 'Pequenos Milagres',
      ratings: ['bruno=4'],
    }),
    ON('2026-11-19'),
  )

  expect(await due(fixture, '2026-11-20')).toEqual([
    {
      kind: 'reminder',
      session: id,
      person: 'iara',
      title: 'Como foi Pequenos Milagres?',
      body: 'Dá a nota em 1 toque',
      target: 'quickReaction',
      tag: `reminder:${id}`,
    },
  ])
})

test('tonight’s film reminds every Presente, until three days after', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
    ON('2026-11-15'),
  )
  const film = out.films[0]!
  await fixture.ok(
    confirmTonight({ session: out.session.id, film: film.id }),
    ON('2026-11-17'),
    { owner: 'bruno' },
  )

  expect(await due(fixture, '2026-11-17')).toEqual([])
  const reminders = await due(fixture, '2026-11-20')
  expect(reminders.map((r) => [r.person, r.title, r.target])).toEqual([
    ['bruno', `Como foi ${film.title}?`, 'quickReaction'],
    ['iara', `Como foi ${film.title}?`, 'quickReaction'],
  ])
  expect(await due(fixture, '2026-11-21')).toEqual([])
})

test('a Presente is reminded once per Session, ever', async () => {
  const fixture = useFixture()
  const id = await openOn(fixture, '2026-11-19')
  await fixture.ok(
    markNotified({
      kind: 'reminder',
      session: id,
      person: 'bruno',
      date: '2026-11-20',
    }),
  )

  expect(await due(fixture, '2026-11-20')).toEqual([])
  expect(await due(fixture, '2026-11-21')).toEqual([])
})

test('a Session of five days ago is not due', async () => {
  const fixture = useFixture()
  await openOn(fixture, '2026-11-15')

  expect(await due(fixture, '2026-11-20')).toEqual([])
})

test('a deleted Session and "não vimos nada" are not due', async () => {
  const fixture = useFixture()
  const kept = await openOn(fixture, '2026-11-19')
  await fixture.ok(
    recordFeedback({
      session: kept,
      film: 'Pequenos Milagres',
      ratings: ['bruno=4'],
    }),
    ON('2026-11-19'),
  )
  await fixture.ok(
    deleteSession({ session: kept, mode: 'keep_taste' }),
    ON('2026-11-19'),
    { owner: 'bruno' },
  )
  const nothing = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
    ON('2026-11-19'),
  )
  await fixture.ok(
    recordFeedback({ session: nothing.session.id, film: null }),
    ON('2026-11-19'),
  )

  expect(await due(fixture, '2026-11-20')).toEqual([])
})

test('an unknown kind is invalid usage', async () => {
  const fixture = useFixture()
  const outcome = await fixture.run(dueNotifications('poke'))

  expect(outcome).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage' } },
  })
})

// Push subscriptions

// Inscrições de aviso [pushSubscription] (#578, map #457): one per browser
// of a Pessoa, in `push/<slug>.json` on the DataStore. An endpoint belongs
// to one Pessoa at a time.

const phone: NewPushSubscription = {
  endpoint: 'https://push.example/phone',
  keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
  device: 'Chrome no Android',
}

const laptop: NewPushSubscription = {
  endpoint: 'https://push.example/laptop',
  keys: { p256dh: 'BLaptopKey', auth: 'laptopAuth' },
  device: 'Firefox no Windows',
}

// Inscrição de aviso:
test('subscribing lists it with today’s date and every Aviso kind', async () => {
  const fixture = useFixture()
  await fixture.ok(subscribePush('iara', phone))

  expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([
    { ...phone, created_on: '2026-11-20', kinds: null },
  ])
  expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([])
  const file = JSON.parse(fixture.docs.read('push/iara.json'))
  expect(file).toEqual([
    {
      endpoint: phone.endpoint,
      keys: phone.keys,
      created_on: '2026-11-20',
      device: phone.device,
    },
  ])
})

test('the same endpoint replaces its keys and keeps her kinds', async () => {
  const fixture = useFixture()
  await fixture.ok(subscribePush('iara', phone), {
    FILMES_HOJE: '2026-11-18',
  })
  await fixture.ok(subscribePush('iara', laptop))
  await fixture.ok(setPushKinds('iara', phone.endpoint, ['reminder']))
  const renewed = { ...phone, keys: { p256dh: 'BNew', auth: 'newAuth' } }
  await fixture.ok(subscribePush('iara', renewed))

  expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([
    { ...renewed, created_on: '2026-11-18', kinds: ['reminder'] },
    { ...laptop, created_on: '2026-11-20', kinds: null },
  ])
})

test('subscribing the endpoint for another Pessoa moves it', async () => {
  const fixture = useFixture()
  await fixture.ok(subscribePush('iara', phone))
  await fixture.ok(setPushKinds('iara', phone.endpoint, []))
  await fixture.ok(subscribePush('bruno', phone))

  expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([])
  expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([
    { ...phone, created_on: '2026-11-20', kinds: null },
  ])
  expect(fixture.docs.exists('push/iara.json')).toBe(false)
})

test('unsubscribing takes only her endpoint', async () => {
  const fixture = useFixture()
  await fixture.ok(subscribePush('iara', phone))
  await fixture.ok(subscribePush('iara', laptop))
  await fixture.ok(unsubscribePush('iara', phone.endpoint))
  await fixture.ok(unsubscribePush('bruno', laptop.endpoint))

  expect(
    (await fixture.ok(pushSubscriptions('iara'))).map((s) => s.endpoint),
  ).toEqual([laptop.endpoint])
})

test('a gone endpoint is dropped from whoever has it', async () => {
  const fixture = useFixture()
  await fixture.ok(subscribePush('iara', phone))
  await fixture.ok(subscribePush('bruno', laptop))
  await fixture.ok(dropPushSubscription(laptop.endpoint))
  await fixture.ok(dropPushSubscription('https://push.example/unknown'))

  expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([])
  expect(await fixture.ok(pushSubscriptions('iara'))).toHaveLength(1)
})

test('kinds are checked, and only her own endpoint takes them', async () => {
  const fixture = useFixture()
  await fixture.ok(subscribePush('iara', phone))

  const unknownKind = await fixture.run(
    setPushKinds('iara', phone.endpoint, ['party']),
  )
  expect(unknownKind.output).toMatchObject({
    error: { code: 'invalid_usage' },
  })
  const notHers = await fixture.run(
    setPushKinds('bruno', phone.endpoint, ['reminder']),
  )
  expect(notHers.output).toMatchObject({ error: { code: 'not_found' } })
  const subscribeUnknown = await fixture.run(
    subscribePush('iara', { ...laptop, kinds: ['party'] }),
  )
  expect(subscribeUnknown.output).toMatchObject({
    error: { code: 'invalid_usage' },
  })
})

test('a null kinds takes every kind, a list only its own', async () => {
  const fixture = useFixture()
  const all = await fixture.ok(subscribePush('iara', phone))
  const none = await fixture.ok(setPushKinds('iara', phone.endpoint, []))

  expect(takesKind(all, 'reminder')).toBe(true)
  expect(takesKind(none, 'reminder')).toBe(false)
})

test('a file that is not a list of them is invalid_data', async () => {
  const fixture = useFixture()
  fixture.docs.write('push/iara.json', '[{"endpoint": 1}]')

  expect((await fixture.run(pushSubscriptions('iara'))).output).toMatchObject({
    error: { code: 'invalid_data' },
  })
})

test('a missing Pessoa is not_found', async () => {
  const fixture = useFixture()
  const outcomes = [
    await fixture.run(subscribePush('ninguem', phone)),
    await fixture.run(pushSubscriptions('ninguem')),
    await fixture.run(unsubscribePush('ninguem', phone.endpoint)),
    await fixture.run(setPushKinds('ninguem', phone.endpoint, [])),
  ]
  for (const { output } of outcomes)
    expect(output).toMatchObject({ error: { code: 'not_found' } })
})

describe('deviceLabel', () => {
  test.each([
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Chrome no Android',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Safari no iPhone',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Firefox no Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Edge no Windows',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
      'Samsung Internet no Android',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      'Safari no Mac',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome no Linux',
    ],
    ['curl/8.0', 'Navegador'],
  ])('%s', (agent, label) => {
    expect(deviceLabel(agent)).toBe(label)
  })
})
