// Sending the Convites of a Session (#585): called by the app right after
// the commit that opened the Session or changed its Presentes, off the
// request path. It never fails: what goes wrong is logged, and the Session
// stays as it was.

import { Effect } from 'effect'
import type { EngineServices } from '../runtime/Engine.ts'
import { Run } from '../runtime/Run.ts'
import { deliverAll, type NotificationSend, type Tally } from './deliver.ts'
import { sessionInvites } from './kinds/invite.ts'

/** The Convites Session `session` owes, to the browsers that take them;
 * null when they could not be worked out. */
export const sendSessionInvites = (
  session: string,
  send: NotificationSend,
): Effect.Effect<Tally | null, never, EngineServices | Run> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const tally: Tally = { sent: 0, dropped: 0, failed: 0 }
    yield* deliverAll(yield* sessionInvites(session), today, send, tally)
    return tally
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logError(`notifications: invites of ${session}`, cause),
        null,
      ),
    ),
  )
