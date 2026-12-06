// The Aviso kinds, one file each. A later map adds its kind here.

import { engineError } from '../../runtime/EngineError.ts'
import { Effect } from 'effect'
import type { NotificationKind } from '../Notification.ts'
import { arrival } from './arrival.ts'
import { invite } from './invite.ts'
import { reminder } from './reminder.ts'

export const NOTIFICATION_KINDS: ReadonlyArray<NotificationKind> = [
  reminder,
  invite,
  arrival,
]

/** The kind by name; an unknown one is `invalid_usage`. */
export const notificationKind = (name: string) => {
  const kind = NOTIFICATION_KINDS.find((k) => k.name === name)
  return kind === undefined
    ? engineError('invalid_usage', `não há Aviso do tipo '${name}'`)
    : Effect.succeed(kind)
}
