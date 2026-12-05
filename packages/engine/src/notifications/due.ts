import { Effect } from 'effect'
import { Run } from '../runtime/Run.ts'
import { notificationKind } from './kinds/index.ts'

/** The Avisos of `kind` due today (the request's `Run.today`). */
export const dueNotifications = (kind: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    return yield* (yield* notificationKind(kind)).due(today)
  })
