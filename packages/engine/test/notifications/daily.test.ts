// The daily sender (#584, map #457): at 12:00 in São Paulo, and once at
// start-up when today's run is missing, every Aviso kind's due list goes to
// the Inscrições de aviso of each Pessoa that take the kind, marked before
// it is sent.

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
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const ON = (date: string) => ({ FILMES_HOJE: date })

const device = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: `${endpoint}-key`, auth: `${endpoint}-auth` },
  device: 'Chrome no Android',
})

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
const pushService = (answers: Record<string, PushOutcome> = {}) => {
  const got: Array<{ notification: Notification; endpoint: string }> = []
  const send: NotificationSend = (notification, subscription) => {
    got.push({ notification, endpoint: subscription.endpoint })
    return Promise.resolve(answers[subscription.endpoint] ?? 'sent')
  }
  return { got, send }
}

const SAO_PAULO_NOON = Date.parse('2026-11-20T12:00:00-03:00')

describe('notificationDelay', () => {
  test('waits for the next 12:00 in São Paulo', () => {
    const hour = 60 * 60 * 1000
    expect(notificationDelay(SAO_PAULO_NOON - hour)).toBe(hour)
    expect(notificationDelay(SAO_PAULO_NOON)).toBe(24 * hour)
    expect(notificationDelay(SAO_PAULO_NOON + hour)).toBe(23 * hour)
  })
})

describe('the daily sender', () => {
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
    expect(service.got.map((p) => [p.notification.person, p.endpoint])).toEqual(
      [
        ['bruno', 'https://push/bruno'],
        ['iara', 'https://push/iara'],
      ],
    )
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
})
