// Sessions gone quiet: the ones whose last activity was some days before
// today. The Lembrete (#580) asks for those of one to three days ago. (The
// home's "Como foi?" card, #546, reads its own in `stale.ts`.)

import { Effect } from 'effect'
import {
  isMapping,
  pyStrValue,
  pyTruthy,
  type YamlValue,
} from '../data/yaml.ts'
import type { YamlMapping } from '../data/yaml.ts'
import { isDeleted, readSessionFile, sessionIds } from './file.ts'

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

export interface QuietSession {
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
