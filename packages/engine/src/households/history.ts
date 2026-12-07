// The Casa's history (#492): its Sessions, the latest first, each with the
// chosen film and the reactions told, and each member's Satisfação over
// the Casa's own window, as a Session of the Casa reads it. Only a Dono
// member sees it, as the Casa itself.

import { Effect } from 'effect'
import { pyRound } from '../compat/number.ts'
import { groupSatisfaction } from '../recommendation/group-satisfaction.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { listSessions } from '../sessions/open.ts'
import { recordedFeedback, type ToldReaction } from '../sessions/told.ts'
import { textOrNull } from '../sqlite/row.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { offered } from '../stats/year-in-review.ts'
import { readHousehold } from './households.ts'
import { displayTitleSql } from '../catalog/title.ts'

export interface HouseholdSession {
  readonly id: string
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly open: boolean
  readonly attendees: ReadonlyArray<string>
  /** The chosen film's IMDb id; null while open or "não vimos nada". */
  readonly chosen: string | null
  readonly chosenTitle: string | null
  /** As the Feedback told them; none while open. */
  readonly reactions: ReadonlyArray<ToldReaction>
}

export interface MemberSatisfaction {
  readonly person: string
  /** Rounded to 4 places; null with no reaction in the Casa's window. */
  readonly satisfaction: number | null
  /** The Casa's Sessions of her window she reacted in. */
  readonly sessions: number
}

export interface HouseholdHistory {
  readonly household: string
  /** The latest first, as the Sessions list. */
  readonly sessions: ReadonlyArray<HouseholdSession>
  /** In the members' order. */
  readonly satisfaction: ReadonlyArray<MemberSatisfaction>
  /** The years of its Retrospectivas on offer (#625), the latest first. */
  readonly reviewYears: ReadonlyArray<number>
}

/** The history of Casa `household`, to a Dono member. */
export const householdHistory = (input: {
  readonly household: string
}): Effect.Effect<
  HouseholdHistory,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const household = yield* readHousehold(input)
    const { weights } = yield* Environment
    const { today } = yield* Run
    const { sessions } = yield* listSessions
    const own = sessions.filter(
      (s) => s.household?.household === household.household,
    )
    const told = yield* Effect.forEach(own, (s) =>
      s.open ? Effect.succeed(null) : recordedFeedback(s.id),
    )
    const [titles, group] = yield* (yield* Sqlite).read((db) =>
      Effect.all([
        Effect.forEach(own, (s) =>
          s.chosen === null
            ? Effect.succeed(null)
            : Effect.map(
                db.all(
                  `SELECT ${displayTitleSql('filmes')} AS titulo FROM filmes WHERE id = ?`,
                  s.chosen,
                ),
                (rows) =>
                  rows[0] === undefined ? null : textOrNull(rows[0], 'titulo'),
              ),
        ),
        groupSatisfaction(db, household.members, weights.satisfaction.window, {
          household: household.household,
          strict: true,
        }),
      ]),
    )
    return {
      household: household.household,
      sessions: own.map((s, i) => ({
        id: s.id,
        date: s.date,
        open: s.open,
        attendees: s.attendees as string[],
        chosen: s.chosen,
        chosenTitle: titles[i] ?? s.chosenTitle,
        reactions: told[i]?.reactions ?? [],
      })),
      satisfaction: household.members.map((person) => {
        const mine = group.people.get(person)
        return {
          person,
          satisfaction:
            mine === undefined ? null : pyRound(mine.satisfaction, 4),
          sessions: mine?.sessions ?? 0,
        }
      }),
      reviewYears: [...new Set(own.map((s) => Number(s.date.slice(0, 4))))]
        .filter((year) => offered(year, today))
        .toSorted((a, b) => b - a),
    }
  })
