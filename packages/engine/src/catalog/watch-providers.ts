// Where to watch a film in Brazil (#478): TMDB's watch providers,
// JustWatch's data, for one film (the film's page) or for each film of a
// Recomendação (the MCP's `recommend`). Without a key or on a failure there
// is no value and the request carries the source's warning.

import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import {
  JUSTWATCH_ATTRIBUTION,
  type WatchProviders,
} from '../sources/WatchProviders.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'

export interface WatchProvidersRequest {
  /** The film's Catalog id (tt...). */
  readonly film: string
}

export interface FilmWatchProviders {
  readonly film: string
  /** null when TMDB did not answer or does not know the film. */
  readonly watchProviders: WatchProviders | null
  /** TMDB's and JustWatch's notices, when a value came. */
  readonly attributions: ReadonlyArray<
    typeof TMDB_ATTRIBUTION | typeof JUSTWATCH_ATTRIBUTION
  >
  readonly warnings: ReadonlyArray<string>
}

/** Where to watch the film. Fails `unknown_target` on an id out of the
 * Catalog. */
export const watchProviders = (
  request: WatchProvidersRequest,
): Effect.Effect<
  FilmWatchProviders,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const known = yield* (yield* Sqlite).read((db) =>
      db.get('SELECT 1 FROM filmes WHERE id = ?', request.film),
    )
    if (known === undefined)
      return yield* engineError(
        'unknown_target',
        `${request.film} não está no Catálogo`,
      )
    const run = yield* Run
    const before = (yield* run.warnings).length
    const providers = yield* (yield* Tmdb).watchProviders(request.film)
    return {
      film: request.film,
      watchProviders: providers,
      attributions:
        providers === null ? [] : [TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION],
      warnings: (yield* run.warnings).slice(before),
    }
  })

type WithProviders<F> = F & { readonly watchProviders?: WatchProviders }

/** A Recomendação's films each with where to watch it, when TMDB knows the
 * film (the others as they are), and its warnings with the source's.
 * Outside `recommend` so its recorded outputs stay whole. */
export const withWatchProviders = <
  F extends { readonly id: string },
  R extends {
    readonly films: ReadonlyArray<F>
    readonly warnings: ReadonlyArray<string>
  },
>(
  recommendation: R,
): Effect.Effect<
  R & { readonly films: ReadonlyArray<WithProviders<F>> },
  EngineError | SqliteError,
  Tmdb | Run
> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const run = yield* Run
    const before = (yield* run.warnings).length
    const films = yield* Effect.forEach(recommendation.films, (film) =>
      Effect.map(tmdb.watchProviders(film.id), (providers): WithProviders<F> =>
        providers === null ? film : { ...film, watchProviders: providers },
      ),
    )
    const added = (yield* run.warnings).slice(before)
    return {
      ...recommendation,
      films,
      warnings: [...recommendation.warnings, ...added],
    }
  })
