// How an Aviso reaches a Pessoa's browsers, for the daily sender
// (`daily.ts`, #584) and for the Convite, sent at once (`invites.ts`,
// #585): she is marked before the push (`markNotified`), so two runs that
// overlap still send her each Aviso at most once. Her browsers' answers:
//
// - `sent`: done.
// - `gone` (404, 410): the browser dropped the Inscrição; it is deleted.
// - `failed`: logged and counted. When none of her browsers took it, the
//   mark is taken back, so a later run may try again.
//
// A Pessoa with no browser that takes the kind is not marked.

import { Effect } from 'effect'
import type { Notification } from './Notification.ts'
import { markNotified, unmarkNotified } from './notified.ts'
import {
  dropPushSubscription,
  pushSubscriptions,
  takesKind,
  type PushSubscription,
} from './subscriptions.ts'

/** What a push service answered for one browser. */
export type PushOutcome = 'sent' | 'gone' | 'failed'

/** Pushes one Aviso to one browser. A rejection counts as `failed`. */
export type NotificationSend = (
  notification: Notification,
  subscription: PushSubscription,
) => Promise<PushOutcome>

/** What a run did: pushes a browser took, browsers dropped as gone,
 * pushes that failed. */
export interface Tally {
  sent: number
  dropped: number
  failed: number
}

/** What the Aviso is about, for the log. */
const subject = (notification: Notification) =>
  notification.session ?? notification.film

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
    // An Aviso about a film was remembered by its kind (the Chegou).
    const mark =
      notification.session === null
        ? null
        : {
            kind: notification.kind,
            session: notification.session,
            person: notification.person,
          }
    if (mark !== null && !(yield* markNotified({ ...mark, date }))) return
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
          `notifications: ${notification.kind} for ${notification.person} in ${subject(notification)} failed on ${browser.device}`,
        )
      }
    }
    if (!reached && failed && mark !== null) yield* unmarkNotified(mark)
  })

/** Each Aviso, marked on `date`, to her browsers; one that fails on the
 * way counts as failed and the others still go. */
export const deliverAll = (
  notifications: ReadonlyArray<Notification>,
  date: string,
  send: NotificationSend,
  tally: Tally,
) =>
  Effect.forEach(
    notifications,
    (notification) =>
      deliver(notification, date, send, tally).pipe(
        Effect.catchCause((cause) =>
          Effect.andThen(
            Effect.sync(() => tally.failed++),
            Effect.logError(
              `notifications: ${notification.kind} for ${notification.person} in ${subject(notification)}`,
              cause,
            ),
          ),
        ),
      ),
    { discard: true },
  )
