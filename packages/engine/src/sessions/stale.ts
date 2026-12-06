// Sessions gone quiet. Como foi? (#546): the open Sessions of the
// logged-in Dono whose current version is from before today; without
// Feedback the Satisfação and the Aposta never learn, so the home asks how
// each went. The Lembrete (#580): the Sessions whose last activity was one
// to three days ago. Reads: no rule changes, nothing is written.

import { Effect } from 'effect'
import {
  isMapping,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import {
  currentVersion,
  isDeleted,
  isOpen,
  readSession,
  readSessionFile,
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
  const { today } = yield* Run
  const sessions: StaleSession[] = []
  if (owner === null) return { sessions }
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
    a.date === b.date ? b.id.localeCompare(a.id) : b.date.localeCompare(a.date),
  )
  return { sessions }
})

const DAY_MS = 86_400_000

/** Days from `from` to `to`, both `YYYY-MM-DD`. */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)

const dateOf = (value: YamlValue | undefined): string | null =>
  value !== undefined && pyTruthy(value) ? pyStrValue(value) : null

/** The day of the Session's last activity: its current version (`date`,
 * or `redone_on` after a redo), the confirmation of tonight's film, or its
 * Feedback (recorded or corrected). */
export const lastActivity = (front: YamlMapping): string => {
  const tonight = front.get('tonight')
  const feedback = front.get('feedback')
  const dates = [
    dateOf(front.get('date')),
    dateOf(front.get('redone_on')),
    isMapping(tonight) ? dateOf(tonight.get('date')) : null,
    ...(isMapping(feedback)
      ? [
          dateOf(feedback.get('recorded_on')),
          dateOf(feedback.get('corrected_on')),
        ]
      : []),
  ].filter((date): date is string => date !== null)
  return dates.sort().at(-1) ?? ''
}

/** A Session gone quiet, as the Lembrete reads it. */
interface QuietSession {
  readonly id: string
  readonly frontmatter: YamlMapping
  /** Days since its last activity. */
  readonly days: number
}

/** The Sessions not deleted whose last activity was `from` to `to` days
 * before `today`, both inclusive, in id order. */
export const quietSessions = (today: string, from: number, to: number) =>
  Effect.gen(function* () {
    const quiet: QuietSession[] = []
    for (const id of yield* sessionIds) {
      const { frontmatter } = yield* readSessionFile(id)
      if (isDeleted(frontmatter)) continue
      const days = daysBetween(lastActivity(frontmatter), today)
      if (days >= from && days <= to) quiet.push({ id, frontmatter, days })
    }
    return quiet
  })
