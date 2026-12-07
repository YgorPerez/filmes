// A Casa's Serviços (#494): the streaming services of Brazil it has, TMDB
// provider ids, which Só o que temos reads (#496). The list to pick from is
// TMDB's `/watch/providers/movie` for Brazil (JustWatch's data), the most
// common first, cached 7 days like where to watch a film.
//
// Setting them replaces the Casa's list. A new id must be on TMDB's list
// (`unknown_service` otherwise); without the list (no key, TMDB down) the
// Casa keeps or drops what it has but gains nothing (`source_unavailable`),
// so a Dono can still take a service out.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import {
  JUSTWATCH_ATTRIBUTION,
  serviceWithId,
  type StreamingService,
} from '../sources/WatchProviders.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { readHouseholdFile, writeHousehold } from './Household.ts'
import { change, toJson, type HouseholdJson } from './households.ts'

export interface StreamingServicesJson {
  /** The services of Brazil, the most common first; null when TMDB did not
   * answer. */
  readonly services: ReadonlyArray<StreamingService> | null
  /** TMDB's and JustWatch's notices, when the list came. */
  readonly attributions: ReadonlyArray<
    typeof TMDB_ATTRIBUTION | typeof JUSTWATCH_ATTRIBUTION
  >
  readonly warnings: ReadonlyArray<string>
}

/** The streaming services of Brazil a Casa picks from. */
export const streamingServices: Effect.Effect<
  StreamingServicesJson,
  EngineError | SqliteError,
  Tmdb | Run
> = Effect.gen(function* () {
  const run = yield* Run
  const before = (yield* run.warnings).length
  const services = yield* (yield* Tmdb).streamingServices
  return {
    services,
    attributions:
      services === null ? [] : [TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION],
    warnings: (yield* run.warnings).slice(before),
  }
})

export interface HouseholdServicesInput {
  readonly household: string
  /** TMDB provider ids; the Casa's whole list, which replaces the one it
   * had. */
  readonly services: readonly number[]
}

/** Sets the Casa's Serviços, in the order given, each once. */
export const setHouseholdServices = (
  input: HouseholdServicesInput,
): Effect.Effect<
  HouseholdJson,
  EngineError | SqliteError | GitError,
  DataStore | Tmdb | Run
> =>
  Effect.gen(function* () {
    const wanted = [...new Set(input.services)]
    // TMDB is asked before the write lock, and only when the Casa gains a
    // service; inside it, the Casa is read again.
    const before = yield* readHouseholdFile(input.household)
    const gains = wanted.some((id) => !before?.services.includes(id))
    const known = gains ? yield* (yield* Tmdb).streamingServices : null
    return yield* change(input.household, 'serviços de', (h) =>
      Effect.gen(function* () {
        const added = wanted.filter((id) => !h.services.includes(id))
        if (added.length > 0 && known === null)
          return yield* engineError(
            'source_unavailable',
            'sem a lista de Serviços do TMDB, a Casa não ganha Serviço novo agora',
          )
        const unknown = added.find(
          (id) => known === null || serviceWithId(known, id) === undefined,
        )
        if (unknown !== undefined)
          return yield* engineError(
            'invalid_usage',
            `nenhum Serviço ${unknown} no Brasil`,
            'unknown_service',
          )
        const updated = { ...h, services: wanted }
        yield* writeHousehold(updated)
        return toJson(updated)
      }),
    )
  })
