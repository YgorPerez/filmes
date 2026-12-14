// Como foi? (#546): the open Sessions of the logged-in Dono whose current
// version is from before today. Without Feedback the Satisfação and the
// Aposta never learn, so the home asks how each went. A read: no rule
// changes, nothing is written.

import { withMarkdown } from '../data/DataStore.ts'
import { Effect } from 'effect'
import { pyStrValue } from '../data/yaml.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import {
  currentVersion,
  isOpen,
  readSession,
  sessionAttendees,
  sessionIds,
  storedTonight,
} from './file.ts'

/** An open Session to tell, as the home asks for it. */
export interface StaleSession {
  readonly id: string
  /** Its current version's date (`YYYY-MM-DD`). */
  readonly date: string
  readonly attendees: ReadonlyArray<string>
  /** The film a Dono confirmed for tonight (#398), or null. */
  readonly tonight: { readonly film: string; readonly title: string } | null
}

const staleOf = (
  id: string,
  front: Parameters<typeof isOpen>[0],
  owner: string,
  today: string,
): StaleSession | null => {
  const attendees = sessionAttendees(front)
  const date = pyStrValue(currentVersion(front).get('date') ?? null)
  if (!isOpen(front) || !attendees.includes(owner) || date >= today) return null
  return { id, date, attendees, tonight: storedTonight(front) }
}

/** The logged-in Dono's stale Sessions, the latest first; none with no
 * Dono logged in. */
export const staleSessions = Effect.gen(function* () {
  const owner = yield* Owner
  const sessions: StaleSession[] = []
  if (owner === null) return { sessions }
  const { today } = yield* Run
  return yield* withMarkdown(
    ['sessions'],
    Effect.gen(function* () {
      for (const id of yield* sessionIds) {
        const file = yield* readSession(id).pipe(
          Effect.catchIf(
            (error) => error.code === 'deleted_session',
            () => Effect.succeed(null),
          ),
        )
        const stale = file && staleOf(id, file.frontmatter, owner, today)
        if (stale) sessions.push(stale)
      }
      sessions.sort((a, b) =>
        a.date === b.date
          ? b.id.localeCompare(a.id)
          : b.date.localeCompare(a.date),
      )
      return { sessions }
    }),
  )
})
