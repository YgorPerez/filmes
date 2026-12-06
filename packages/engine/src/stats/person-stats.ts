// The Estatísticas [stats] of a Pessoa (#610, map #586): plain counts and
// means over the films of a period, computed on request from the rebuilt
// database. A picture for her page: nothing here is Evidence.

import { Effect } from 'effect'
import { AwardsToml } from '../recommendation/signals/awards.ts'
import { CuratedListsToml } from '../recommendation/signals/curated-lists.ts'
import type { DataStore } from '../data/DataStore.ts'
import { resolvePerson } from '../people/people.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  filmSet,
  narrowTo,
  type StatsAudience,
  type StatsPeriod,
} from './film-set.ts'
import {
  listInView,
  listsInView,
  type ListInView,
} from './progress/film-lists.ts'
import { sections } from './sections/index.ts'

export interface PersonStatsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly period: StatsPeriod
  /** `public`: as anyone may see them, without her private Diário entries
   * (#630). `self`, the default, counts them. */
  readonly audience?: StatsAudience
  /** A Lista's id (#631): the set is then its films she saw in the period. */
  readonly list?: string
}

/** The Lista a request narrowed to. */
export interface StatsList {
  readonly id: string
  readonly title: string
  readonly owner: string
}

export type PersonStats = {
  readonly person: string
  readonly period: StatsPeriod
  /** The Lista of the set; null for all her films. */
  readonly list: StatsList | null
} & Effect.Success<ReturnType<typeof sections>>

/** Every section of her film set for the period, as `audience` may see
 * it, narrowed
 * to a Lista's films when one is given, with the progress on the Listas
 * in view. */
export const statsSections = (
  slug: string,
  period: StatsPeriod,
  audience: StatsAudience,
  list: ReadonlyArray<string> | null,
  filmLists: ReadonlyArray<ListInView>,
) =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const config = {
      curatedLists: yield* environment.readConfig(
        'curated_lists',
        CuratedListsToml,
      ),
      awards: yield* environment.readConfig('awards', AwardsToml),
    }
    return yield* (yield* Sqlite).read((db) =>
      Effect.flatMap(filmSet(db, slug, period, audience), (all) =>
        sections(
          db,
          list === null ? all : narrowTo(all, list),
          environment.weights.stats,
          config,
          filmLists,
        ),
      ),
    )
  })

/** Her stats for the period. Fails `unknown_person` on a name of no one,
 * as her page does, and `not_found` on a Lista she or the asker may not
 * see. */
export const personStats = (
  request: PersonStatsRequest,
): Effect.Effect<
  PersonStats,
  EngineError | SqliteError,
  Sqlite | DataStore | Environment
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const list =
      request.list === undefined
        ? null
        : yield* listInView(person.slug, request.list)
    const computed = yield* statsSections(
      person.slug,
      request.period,
      request.audience ?? 'self',
      list === null ? null : list.items.map((item) => item.film),
      yield* listsInView(person.slug),
    )
    return {
      person: person.slug,
      period: request.period,
      list:
        list === null
          ? null
          : { id: list.id, title: list.title, owner: list.owner },
      ...computed,
    }
  })
