import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { Environment } from '../runtime/EngineError.ts'
import type { Today } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { BACKGROUND_CONCURRENCY } from '../runtime/BackgroundReads.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { type WatchProviders } from '../sources/watch-providers.ts'
import { posterUrl, Tmdb, type Window } from '../sources/Tmdb.ts'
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
  /** TMDB's genres of it, in Portuguese, by the names the films' have. */
  readonly genres: ReadonlyArray<string>
  /** TMDB says it is an animation in Japanese or from Japan. */
  readonly anime: boolean
  /** Where to watch it in Brazil; null for one on no service there, or when
   * TMDB did not say. */
  readonly offers: WatchProviders | null
}

/** TMDB's genres of shows, in Portuguese. One that joins two of a film's
 * (Sci-Fi & Fantasy) is both, so a genre asks for films and shows alike. */
export const TMDB_SHOW_GENRES: Readonly<Record<number, ReadonlyArray<string>>> =
  {
    10759: ['Ação', 'Aventura'],
    16: ['Animação'],
    35: ['Comédia'],
    80: ['Crime'],
    99: ['Documentário'],
    18: ['Drama'],
    10751: ['Família'],
    10762: ['Infantil'],
    9648: ['Mistério'],
    10763: ['Notícias'],
    10764: ['Reality show'],
    10765: ['Ficção científica', 'Fantasia'],
    10766: ['Novela'],
    10767: ['Talk show'],
    10768: ['Guerra', 'Política'],
    37: ['Faroeste'],
  }

const TMDB_ANIMATION = 16

/** Whether an entry of TMDB's lists, of a film or of a show, is an Anime:
 * the rule of `title-kind.ts` on what the list says, for a title IMDb and
 * Wikidata say nothing of yet. The films' lists give no country. */
export const isListedAnime = (entry: unknown): boolean =>
  list(field(entry, 'genre_ids')).includes(TMDB_ANIMATION) &&
  (field(entry, 'original_language') === 'ja' ||
    list(field(entry, 'origin_country')).includes('JP'))

/** A show as TMDB's lists give it. */
type ListedShow = Omit<ShowPremiere, 'tconst' | 'offers'>

/** A show of TMDB's as a Lançamento says it, but for the day it opens. */
export const showFields = (
  show: unknown,
): Omit<ListedShow, 'date'> | undefined => {
  const id = field(show, 'id')
  const title = jsonText(field(show, 'name'))
  if (!Number.isSafeInteger(id) || title === '') return undefined
  return {
    tmdbId: Number(id),
    title,
    originalTitle: jsonText(field(show, 'original_name')) || title,
    popularity: Number(field(show, 'popularity')) || 0,
    poster: posterUrl(field(show, 'poster_path')),
    genres: [
      ...new Set(
        list(field(show, 'genre_ids')).flatMap(
          (genre) => TMDB_SHOW_GENRES[Number(genre)] ?? [],
        ),
      ),
    ],
    anime: isListedAnime(show),
  }
}

const premiereOf = (
  show: unknown,
  { from, to }: Window,
): ListedShow | undefined => {
  const date = jsonText(field(show, 'first_air_date'))
  const fields = showFields(show)
  return fields === undefined || date < from || date > to
    ? undefined
    : { ...fields, date }
}

type Lists = Tmdb['Service']['showPremieres']

/** The shows of both lists of `ask`, each once, by TMDB's id, and whether a
 * service in Brazil offers it: TMDB is asked which only for those. */
export const relevantShows = (ask: Lists, window: Window) =>
  Effect.gen(function* () {
    const { popular } = (yield* Environment).weights.show_premieres
    const byId = new Map<number, { show: unknown; onService: boolean }>()
    for (const which of ['on-service', { popular }] as const)
      for (const show of list(yield* ask(window, which))) {
        const id = field(show, 'id')
        if (Number.isSafeInteger(id) && !byId.has(Number(id)))
          byId.set(Number(id), { show, onService: which === 'on-service' })
      }
    return byId
  })

/** Those that open in the window, the most popular first. */
const listedShows = (window: Window) =>
  Effect.gen(function* () {
    const shows = yield* relevantShows((yield* Tmdb).showPremieres, window)
    return [...shows.values()]
      .flatMap(({ show, onService }) => {
        const premiere = premiereOf(show, window)
        return premiere === undefined ? [] : [{ ...premiere, onService }]
      })
      .toSorted((a, b) => b.popularity - a.popularity || a.tmdbId - b.tmdbId)
  })

const readPremieres = (window: Window) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const premieres = yield* Effect.forEach(
      yield* listedShows(window),
      ({ onService, ...show }) =>
        Effect.gen(function* () {
          const tconst = yield* tmdb.premiereImdbId(show.tmdbId)
          const offers = onService
            ? yield* tmdb.premiereWatchProviders(show.tmdbId)
            : null
          const premiere: ShowPremiere = {
            ...show,
            tconst: tconst ?? null,
            offers,
          }
          return premiere
        }),
      { concurrency: BACKGROUND_CONCURRENCY },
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
    return premieres
  })

/** What `read` gives, in a `Run` of its own: TMDB failing on it neither warns
 * nor stops the rest. The reason goes to the log, and comes as `failure`. */
export const apart = <A, E, R>(
  what: string,
  read: Effect.Effect<A, E, R | Run>,
) =>
  Effect.gen(function* () {
    const { found, failure } = yield* Effect.gen(function* () {
      const found = yield* read
      return { found, failure: yield* (yield* Run).failure }
    }).pipe(
      // Its own: a layer is otherwise built once and shared with the caller.
      Effect.provide(Run.layer, { local: true }),
      Effect.catch((error) =>
        Effect.as(
          Effect.logWarning(`Lançamentos: ${what} were not read`, error),
          { found: undefined, failure: 'internal' },
        ),
      ),
    )
    if (failure !== undefined)
      yield* Effect.logWarning(
        `Lançamentos: TMDB did not answer about ${what} (${failure})`,
      )
    return { found, failure }
  })

/** A list read `apart`: what came of it. `source` names a failure in the
 * caller's `Run`, so nothing is kept of what lacks it. */
export const readApart = <A, E, R>(
  source: string,
  what: string,
  read: Effect.Effect<ReadonlyArray<A>, E, R | Run>,
): Effect.Effect<ReadonlyArray<A>, never, Exclude<R, Run> | Today | Run> =>
  Effect.gen(function* () {
    const { found, failure } = yield* apart(what, read)
    if (failure !== undefined)
      yield* (yield* Run).disableSource(source, failure)
    return found ?? []
  })

/** The show premieres of `window`, the most popular first, those with a
 * tconst already in the Catálogo. */
export const showPremieres = (
  window: Window,
): Effect.Effect<
  ReadonlyArray<ShowPremiere>,
  never,
  Sqlite | DataStore | Tmdb | Environment | Today | Run
> => readApart('tmdb-premieres', 'the shows', readPremieres(window))
