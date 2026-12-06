// The daily sender (#584, map #457): every day at 12:00 in São Paulo, in
// the app's own process, every Aviso kind's due list (`kinds/`) goes to the
// Pessoa's Inscrições de aviso that take the kind. The app gives the push
// itself (`send`, the web push of `frontend/src/platform/web-push.ts`); the
// engine decides who gets what and remembers it.
//
// The day's run is claimed first, in one store transaction
// (`notifications/last-run.json`): a second run that day, from a restart
// or from the other container of a blue-green switch, sends nothing. Then,
// per Aviso, the Pessoa is marked before the push (`markNotified`), so two
// runs that overlap still send her each Aviso at most once. Her browsers'
// answers:
//
// - `sent`: done.
// - `gone` (404, 410): the browser dropped the Inscrição; it is deleted.
// - `failed`: logged and counted, not retried that day. When none of her
//   browsers took it, the mark is taken back and the next day's run tries
//   again, while the kind still has her due (the Lembrete, until D+3).
//
// A Pessoa with no browser that takes the kind is not marked: a browser
// she subscribes before the Aviso stops being due still gets it. The file
// keeps the last run (when, how many sent, dropped and failed), which
// Operações shows.

import { Clock, DateTime, Duration, Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { Run } from '../runtime/Run.ts'
import { TIME_ZONE } from '../runtime/Today.ts'
import { NOTIFICATION_KINDS } from './kinds/index.ts'
import type { Notification } from './Notification.ts'
import { markNotified, unmarkNotified } from './notified.ts'
import {
  dropPushSubscription,
  pushSubscriptions,
  takesKind,
  type PushSubscription,
} from './subscriptions.ts'

/** The hour of the day the Avisos go, in São Paulo. */
const SENDING_HOUR = 12

const LAST_RUN = 'notifications/last-run.json'

/** What a push service answered for one browser. */
export type PushOutcome = 'sent' | 'gone' | 'failed'

/** Pushes one Aviso to one browser. A rejection counts as `failed`. */
export type NotificationSend = (
  notification: Notification,
  subscription: PushSubscription,
) => Promise<PushOutcome>

/** One day's run, as Operações shows it. */
export interface NotificationRun {
  /** The day (`Today`). */
  readonly date: string
  /** When it began and ended (ISO 8601); `finished_at` is null while it
   * runs, or when it stopped halfway. */
  readonly started_at: string
  readonly finished_at: string | null
  /** Pushes a browser took. */
  readonly sent: number
  /** Browsers dropped as gone. */
  readonly dropped: number
  /** Pushes that failed. */
  readonly failed: number
}

/** Milliseconds from `now` to the next 12:00 in São Paulo (at 12:00
 * sharp, the next day's). */
export const notificationDelay = (now: number): number => {
  const here = DateTime.makeZonedUnsafe(now, { timeZone: TIME_ZONE })
  let next = DateTime.setParts(here, {
    hour: SENDING_HOUR,
    minute: 0,
    second: 0,
    millisecond: 0,
  })
  if (DateTime.toEpochMillis(next) <= now)
    next = DateTime.add(next, { days: 1 })
  return DateTime.toEpochMillis(next) - now
}

const isRun = (value: unknown): value is NotificationRun => {
  if (typeof value !== 'object' || value === null) return false
  const r = value as Record<string, unknown>
  return (
    typeof r['date'] === 'string' &&
    typeof r['started_at'] === 'string' &&
    (r['finished_at'] === null || typeof r['finished_at'] === 'string') &&
    ['sent', 'dropped', 'failed'].every((k) => typeof r[k] === 'number')
  )
}

const parseRun = (text: string): NotificationRun | null => {
  try {
    const json: unknown = JSON.parse(text)
    return isRun(json) ? json : null
  } catch {
    return null
  }
}

const readRun = Effect.gen(function* () {
  const text = yield* (yield* DataStore).read(LAST_RUN)
  return text === null ? null : parseRun(text)
})

const writeRun = (message: string, run: NotificationRun) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* store.transactionFiles({ author: ENGINE_AUTHOR, message }, () =>
      store.write(LAST_RUN, `${JSON.stringify(run, null, 2)}\n`),
    )
  })

/** The last day's run, or null before the first. */
export const lastNotificationRun: Effect.Effect<
  NotificationRun | null,
  never,
  DataStore
> = Effect.orElseSucceed(readRun, () => null)

const nowIso = Effect.map(Clock.currentTimeMillis, (now) =>
  new Date(now).toISOString(),
)

/** Claims `date`'s run; null when it was already claimed. */
const claimDay = (date: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const started = yield* nowIso
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `notifications ${date}` },
      () =>
        Effect.gen(function* () {
          const last = yield* readRun
          if (last?.date === date) return null
          const run: NotificationRun = {
            date,
            started_at: started,
            finished_at: null,
            sent: 0,
            dropped: 0,
            failed: 0,
          }
          yield* store.write(LAST_RUN, `${JSON.stringify(run, null, 2)}\n`)
          return run
        }),
    )
  })

interface Tally {
  sent: number
  dropped: number
  failed: number
}

/** One Aviso to every browser of hers that takes its kind. */
const deliver = (
  notification: Notification,
  date: string,
  send: NotificationSend,
  tally: Tally,
) =>
  Effect.gen(function* () {
    const browsers = (yield* pushSubscriptions(notification.person)).filter(
      (s) => takesKind(s, notification.kind),
    )
    if (browsers.length === 0) return
    const mark = {
      kind: notification.kind,
      session: notification.session,
      person: notification.person,
    }
    if (!(yield* markNotified({ ...mark, date }))) return
    let reached = false
    let failed = false
    for (const browser of browsers) {
      const outcome = yield* Effect.promise(() =>
        send(notification, browser).catch((): PushOutcome => 'failed'),
      )
      if (outcome === 'sent') {
        reached = true
        tally.sent++
      } else if (outcome === 'gone') {
        yield* dropPushSubscription(browser.endpoint)
        tally.dropped++
      } else {
        failed = true
        tally.failed++
        yield* Effect.logWarning(
          `notifications: ${notification.kind} for ${notification.person} in ${notification.session} failed on ${browser.device}`,
        )
      }
    }
    if (!reached && failed) yield* unmarkNotified(mark)
  })

/** Today's run, once: every kind's due Avisos to the browsers that take
 * them; null when today's run was already claimed. See the header. */
export const sendDueNotifications = (
  send: NotificationSend,
): Effect.Effect<NotificationRun | null, never, EngineServices | Run> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const claimed = yield* claimDay(today)
    if (claimed === null) return null
    const tally: Tally = { sent: 0, dropped: 0, failed: 0 }
    for (const kind of NOTIFICATION_KINDS)
      for (const notification of yield* kind.due(today))
        yield* deliver(notification, today, send, tally).pipe(
          Effect.catchCause((cause) =>
            Effect.andThen(
              Effect.sync(() => tally.failed++),
              Effect.logError(
                `notifications: ${notification.kind} for ${notification.person} in ${notification.session}`,
                cause,
              ),
            ),
          ),
        )
    const run = { ...claimed, ...tally, finished_at: yield* nowIso }
    yield* writeRun(`notifications ${today}: ${tally.sent} sent`, run)
    return run
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logError('notifications: run failed', cause), null),
    ),
  )

/** One run in a request of its own (its own `Run.today`), reported. */
const runOnce = (
  send: NotificationSend,
  report: (run: NotificationRun | null) => void,
) =>
  sendDueNotifications(send).pipe(
    Effect.provide(Run.layer),
    Effect.flatMap((run) => Effect.sync(() => report(run))),
  )

/** The sender of the process, forever: once at start-up when it is past
 * 12:00 (today's run, unless claimed), then every day at 12:00. Each run
 * goes to `report`; null is a run that found the day already claimed. */
export const notificationSchedule = (
  send: NotificationSend,
  report: (run: NotificationRun | null) => void,
): Effect.Effect<never, never, EngineServices | Run> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const here = DateTime.makeZonedUnsafe(now, { timeZone: TIME_ZONE })
    if (DateTime.getPart(here, 'hour') >= SENDING_HOUR)
      yield* runOnce(send, report)
    return yield* Effect.forever(
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis
        yield* Effect.sleep(Duration.millis(notificationDelay(at)))
        yield* runOnce(send, report)
      }),
    )
  })
