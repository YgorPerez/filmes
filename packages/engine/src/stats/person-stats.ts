// The Estatísticas [stats] of a Pessoa (#610, map #586): plain counts and
// means over the films of a period, computed on request from the rebuilt
// database. A picture for her page: nothing here is Evidence.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { resolvePerson } from '../people/people.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { filmSet, type StatsPeriod } from './film-set.ts'
import { sections } from './sections/index.ts'

export interface PersonStatsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly period: StatsPeriod
}

export type PersonStats = {
  readonly person: string
  readonly period: StatsPeriod
} & Effect.Success<ReturnType<typeof sections>>

/** Her stats for the period. Fails `unknown_person` on a name of no one,
 * as her page does. */
export const personStats = (
  request: PersonStatsRequest,
): Effect.Effect<
  PersonStats,
  EngineError | SqliteError,
  Sqlite | DataStore | Environment
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    const computed = yield* (yield* Sqlite).read((db) =>
      Effect.flatMap(filmSet(db, person.slug, request.period), (set) =>
        sections(db, set, weights.stats),
      ),
    )
    return { person: person.slug, period: request.period, ...computed }
  })
