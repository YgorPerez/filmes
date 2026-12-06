// The Satisfação of each Pessoa of the group over time (#613): right after
// each of the group's Sessions with Feedback and a chosen film, what the
// default Regra would have weighed for this group then, the same
// computation as the Recomendação's (`recommendation/group-satisfaction.ts`).
// A Casa's series (#626) reads only the Casa's Sessions, its window of #492.

import { Effect } from 'effect'
import { pyRound } from '../../compat/number.ts'
import { satisfactionHistory } from '../../recommendation/group-satisfaction.ts'
import { Environment } from '../../runtime/Environment.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import { text } from '../../sqlite/row.ts'

export interface SatisfactionPoint {
  readonly session: string
  readonly date: string
  /** In the order asked; null with no reaction in her window. Rounded to 4
   * places, as `satisfactionNow`. */
  readonly people: ReadonlyArray<{
    readonly person: string
    readonly satisfaction: number | null
  }>
  /** Rounded to 4 places; null with fewer than two satisfactions. */
  readonly disagreement: number | null
}

const rounded = (value: number | null): number | null =>
  value === null ? null : pyRound(value, 4)

/** The series, the oldest first; none for a single Pessoa, who is behind
 * nobody. With a Casa's slug, its window is the Casa's Sessions (#492). */
export const satisfactionOverTime = (
  people: ReadonlyArray<string>,
  sessions: ReadonlySet<string>,
  household: string | null = null,
) =>
  Effect.gen(function* () {
    if (people.length < 2) return []
    const { weights } = yield* Environment
    const after = yield* (yield* Sqlite).read((db) =>
      satisfactionHistory(
        db,
        people,
        weights.satisfaction.window,
        sessions,
        household,
      ),
    )
    return after.map(({ session, group }): SatisfactionPoint => ({
      session: text(session, 'id'),
      date: text(session, 'data'),
      people: people.map((person) => ({
        person,
        satisfaction: rounded(group.people.get(person)?.satisfaction ?? null),
      })),
      disagreement: rounded(group.disagreement),
    }))
  })
