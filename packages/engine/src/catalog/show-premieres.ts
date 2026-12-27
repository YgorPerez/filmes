import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { Environment } from '../runtime/EngineError.ts'
import type { Today } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import {
  field,
  jsonText,
  list,
  ON_DEMAND_CONCURRENCY,
} from '../sources/Source.ts'
import { posterUrl, Tmdb } from '../sources/Tmdb.ts'
import type { Sqlite } from '../sqlite/Sqlite.ts'
import { joinCatalog } from './additions.ts'

// The show premieres [show premieres] (#4082, spec #4076, ADR 0018): the Séries de TV whose first season opens in the
// window of the Lançamentos, on a service in Brazil or among the `[show_premieres] popular` most popular of the
// window. Reading them puts in the Catálogo those it lacks. They are read in a `Run` of their own, so TMDB failing on
// them neither warns nor stops the films; the reason goes to the log.

export interface ShowPremiere {
  readonly tmdbId: number
  /** Null when TMDB has no IMDb id of it: it is then not in the Catálogo. */
  readonly tconst: string | null
  /** TMDB's title in pt-BR. */
  readonly title: string
  /** The same as `title` when TMDB gives only one. */
  readonly originalTitle: string
  /** `YYYY-MM-DD`: when the first season opens. TMDB has no date per
   * country for shows. */
  readonly date: string
  readonly popularity: number
  readonly poster: string | null
}

interface Window {
  readonly from: string
  readonly to: string
}

const premiereOf = (
  show: unknown,
  { from, to }: Window,
): Omit<ShowPremiere, 'tconst'> | undefined => {
  const id = field(show, 'id')
  const title = jsonText(field(show, 'name'))
  const date = jsonText(field(show, 'first_air_date'))
  if (!Number.isSafeInteger(id) || title === '' || date < from || date > to)
    return undefined
  return {
    tmdbId: Number(id),
    title,
    originalTitle: jsonText(field(show, 'original_name')) || title,
    date,
    popularity: Number(field(show, 'popularity')) || 0,
    poster: posterUrl(field(show, 'poster_path')),
  }
}

/** The shows of both lists, each once, the most popular first. */
const listedShows = (window: Window) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const { popular } = (yield* Environment).weights.show_premieres
    const byId = new Map<number, Omit<ShowPremiere, 'tconst'>>()
    for (const which of ['on-service', { popular }] as const)
      for (const show of list(yield* tmdb.showPremieres(window, which))) {
        const premiere = premiereOf(show, window)
        if (premiere !== undefined) byId.set(premiere.tmdbId, premiere)
      }
    return [...byId.values()].sort(
      (a, b) => b.popularity - a.popularity || a.tmdbId - b.tmdbId,
    )
  })

const readPremieres = (window: Window) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const premieres = yield* Effect.forEach(
      yield* listedShows(window),
      (show) =>
        Effect.map(
          tmdb.premiereImdbId(show.tmdbId),
          (tconst): ShowPremiere => ({ ...show, tconst: tconst ?? null }),
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    yield* joinCatalog(
      premieres.flatMap(
        ({ tconst, tmdbId, title, originalTitle, date, poster }) =>
          tconst === null
            ? []
            : [
                {
                  tconst,
                  kind: 'show' as const,
                  tmdbId,
                  title,
                  originalTitle,
                  year: Number(date.slice(0, 4)),
                  poster,
                },
              ],
      ),
    )
    return { premieres, failure: yield* (yield* Run).failure }
  })

/** The show premieres of `window`, the most popular first, those with a
 * tconst already in the Catálogo. When TMDB does not answer, what was read
 * comes, and the caller's result is not kept (`cachedRead`): the next read
 * asks again. */
export const showPremieres = (
  window: Window,
): Effect.Effect<
  ReadonlyArray<ShowPremiere>,
  never,
  Sqlite | DataStore | Tmdb | Environment | Today | Run
> =>
  Effect.gen(function* () {
    const { premieres, failure } = yield* readPremieres(window).pipe(
      // Its own: a layer is otherwise built once and shared with the caller.
      Effect.provide(Run.layer, { local: true }),
      Effect.catch((error) =>
        Effect.as(
          Effect.logWarning('Lançamentos: the shows were not read', error),
          { premieres: [], failure: 'internal' },
        ),
      ),
    )
    if (failure !== undefined) {
      yield* Effect.logWarning(
        `Lançamentos: TMDB did not answer about the shows (${failure})`,
      )
      yield* (yield* Run).disableSource('tmdb-premieres', failure)
    }
    return premieres
  })
