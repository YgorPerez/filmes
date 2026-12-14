// The Lançamentos [releases] (#640): what just came out or is coming out in
// Brazil, from TMDB's now playing and upcoming lists for region BR (cached a
// day), within 30 days before `Today` and 90 after it. A film the Catálogo
// has carries its tconst and, for a viewer, her Nota prevista; one it does
// not still shows, with TMDB's title, poster and date. No Evidence, no Fato.
// Without TMDB, the list is empty and the request warns.
//
// The filters (#1543) combine with AND: Gênero (TMDB's genres of each
// release, any of them), Onde assistir (in cinemas now, or offered in
// Brazil by one of the services by subscription, free or with ads), Na
// minha lista, Já vi and a minimum Nota prevista. The last three are about
// the viewer and the Catálogo: with any of them on, a film outside it drops
// out, and the answer says how many did.

import { Effect } from 'effect'
import { cachedRead } from '../runtime/ResultCache.ts'
import { resolvePerson } from '../people/people.ts'
import { catalogFilm, type Candidate } from '../recommendation/candidates.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { passesServices, withAliases } from './browse-streaming.ts'
import { predictedFor, type Predicted } from './predicted.ts'
import { freshPredictions } from './stored-predictions.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { posterUrl, Tmdb, type ReleaseList } from '../sources/Tmdb.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'

/** The window around `Today`, in days. */
export const RELEASES_BEFORE = 30
export const RELEASES_AFTER = 90

export type ReleaseSort = 'date' | 'predicted'

/** The minimum Nota prevista the filter takes (#1543). */
export const RELEASE_MIN_PREDICTED = [6, 7, 8] as const

/** TMDB's movie genres, in Portuguese (TMDB's own pt-BR names). */
export const TMDB_GENRES: Readonly<Record<number, string>> = {
  28: 'Ação',
  12: 'Aventura',
  16: 'Animação',
  35: 'Comédia',
  80: 'Crime',
  99: 'Documentário',
  18: 'Drama',
  10751: 'Família',
  14: 'Fantasia',
  36: 'História',
  27: 'Terror',
  10402: 'Música',
  9648: 'Mistério',
  10749: 'Romance',
  878: 'Ficção científica',
  10770: 'Cinema TV',
  53: 'Thriller',
  10752: 'Guerra',
  37: 'Faroeste',
}

export interface ReleasesRequest {
  /** The Pessoa whose Nota prevista the Catálogo's films carry, and whom
   * `onWatchlist`, `seen` and `minPredicted` are about. */
  readonly viewer?: string
  /** `YYYY-MM-DD`, narrowing the window, never widening it. */
  readonly from?: string
  readonly to?: string
  /** By date (the default), or by the safe score of her Nota prevista
   * (#1702), highest first. */
  readonly sort?: ReleaseSort
  /** Genres, as `TMDB_GENRES` names them: a release of any of them. */
  readonly genres?: ReadonlyArray<string>
  /** Where to watch it: `cinema` (released on `Today` or before) or a
   * TMDB provider id offering it in Brazil by subscription, free or with
   * ads; any of them. */
  readonly where?: ReadonlyArray<'cinema' | number>
  /** Only the films on her current Watchlist she has not seen. */
  readonly onWatchlist?: boolean
  /** Only the films she has a Já visto of, or only the others. */
  readonly seen?: 'seen' | 'unseen'
  /** Only the films of a Nota prevista of at least this. */
  readonly minPredicted?: (typeof RELEASE_MIN_PREDICTED)[number]
}

/** One Lançamento. `kind` is `cinema` for TMDB's lists; `digital` comes
 * with the BR digital release date of #563's extras. */
export interface Release {
  readonly tmdbId: number
  /** The tconst, when the Catálogo has the film. */
  readonly filmId: string | null
  readonly title: string
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly kind: 'cinema' | 'digital'
  readonly poster: string | null
  /** The viewer's Nota prevista, from 1 to 10. */
  readonly predicted: number | null
  /** How sure the Nota prevista is, 0 to 1 (#1702). */
  readonly confidence: number | null
  /** The Nota prevista less its doubt, which `sort: predicted` goes by
   * (#1702). */
  readonly safe: number | null
  /** TMDB's genres of it, in Portuguese, in TMDB's order. */
  readonly genres: ReadonlyArray<string>
}

export interface Releases {
  readonly items: ReadonlyArray<Release>
  readonly warnings: ReadonlyArray<string>
  /** The genres of the window's releases, before the filters, in
   * alphabetical order: the Gênero filter's choices. */
  readonly genres: ReadonlyArray<string>
  /** With Na minha lista, Já vi or Nota prevista mínima on: how many
   * releases outside the Catálogo dropped out for it. */
  readonly outside?: number
}

const LISTS: ReadonlyArray<ReleaseList> = ['now_playing', 'upcoming']
const DATE = /^\d{4}-\d{2}-\d{2}$/

const shift = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const checkDate = (name: string, value: string | undefined) =>
  value === undefined || (DATE.test(value) && !Number.isNaN(Date.parse(value)))
    ? Effect.void
    : engineError('invalid_usage', `${name} é uma data AAAA-MM-DD: ${value}`)

/** The window: `Today`'s, narrowed by the request. */
const windowOf = (request: ReleasesRequest, today: string) => {
  const from = shift(today, -RELEASES_BEFORE)
  const to = shift(today, RELEASES_AFTER)
  return {
    from:
      request.from !== undefined && request.from > from ? request.from : from,
    to: request.to !== undefined && request.to < to ? request.to : to,
  }
}

interface Listed {
  readonly tmdbId: number
  readonly title: string
  readonly date: string
  readonly poster: string | null
  readonly genres: ReadonlyArray<string>
}

const genresOf = (film: unknown) =>
  list(field(film, 'genre_ids')).flatMap((id) => {
    const name = typeof id === 'number' ? TMDB_GENRES[id] : undefined
    return name === undefined ? [] : [name]
  })

const listed = (film: unknown): Listed | undefined => {
  const id = field(film, 'id')
  const date = jsonText(field(film, 'release_date'))
  const title = jsonText(field(film, 'title'))
  if (!Number.isSafeInteger(id) || !DATE.test(date) || title === '')
    return undefined
  return {
    tmdbId: id as number,
    title,
    date,
    poster: posterUrl(field(film, 'poster_path')),
    genres: genresOf(film),
  }
}

/** Both lists' films in the window, each once, by date and then TMDB id. */
const listedIn = (window: { from: string; to: string }) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const byId = new Map<number, Listed>()
    for (const which of LISTS)
      for (const film of list(yield* tmdb.releases(which))) {
        const item = listed(film)
        if (item === undefined || byId.has(item.tmdbId)) continue
        if (item.date >= window.from && item.date <= window.to)
          byId.set(item.tmdbId, item)
      }
    return [...byId.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.tmdbId - b.tmdbId,
    )
  })

/** The Catálogo's film for each listed one, by TMDB id. */
const inCatalog = (db: Connection, films: ReadonlyArray<Listed>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const found = yield* Effect.forEach(
      films,
      (film) =>
        Effect.gen(function* () {
          const tconst = yield* tmdb.releaseImdbId(film.tmdbId)
          const candidate =
            tconst === undefined ? undefined : yield* catalogFilm(db, tconst)
          return [film.tmdbId, candidate] as const
        }),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const out = new Map<number, Candidate>()
    for (const [id, candidate] of found)
      if (candidate !== undefined) out.set(id, candidate)
    return out
  })

/** By the safe score of the Nota prevista (#1702), the highest first;
 * a film with none last. */
const byPredicted = (a: Release, b: Release) =>
  (b.safe ?? -Infinity) - (a.safe ?? -Infinity)

/** Whether the request filters by something only the Catálogo's films
 * have for her. */
const asksCatalog = (request: ReleasesRequest) =>
  request.onWatchlist === true ||
  request.seen !== undefined ||
  request.minPredicted !== undefined

const checkFilters = (request: ReleasesRequest) =>
  Effect.gen(function* () {
    const genres = Object.values(TMDB_GENRES)
    if (request.genres?.some((genre) => !genres.includes(genre)))
      return yield* engineError(
        'invalid_usage',
        `cada gênero é um de: ${genres.join(', ')}`,
      )
    if (
      request.where?.some(
        (where) =>
          where !== 'cinema' && !(Number.isSafeInteger(where) && where > 0),
      )
    )
      return yield* engineError(
        'invalid_usage',
        'onde assistir é cinema ou o id de um serviço do TMDB',
      )
    if (
      request.minPredicted !== undefined &&
      !RELEASE_MIN_PREDICTED.includes(request.minPredicted)
    )
      return yield* engineError(
        'invalid_usage',
        `a Nota prevista mínima é uma de: ${RELEASE_MIN_PREDICTED.join(', ')}`,
      )
    if (
      request.seen !== undefined &&
      request.seen !== 'seen' &&
      request.seen !== 'unseen'
    )
      return yield* engineError('invalid_usage', 'já vi é seen ou unseen')
  })

/** Her Já vistos and current Watchlist among the Catálogo's `ids`. */
const marksOf = (db: Connection, viewer: string, ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    if (ids.length === 0)
      return { seen: new Set<string>(), listed: new Set<string>() }
    const marks = ids.map(() => '?').join(', ')
    const seen = yield* db.all(
      `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ? AND filme_id IN (${marks})`,
      viewer,
      ...ids,
    )
    const listed = yield* db.all(
      `SELECT DISTINCT filme_id FROM watchlist WHERE pessoa = ? AND filme_id IN (${marks})`,
      viewer,
      ...ids,
    )
    return {
      seen: new Set(seen.map((row) => String(row.filme_id))),
      listed: new Set(listed.map((row) => String(row.filme_id))),
    }
  })

/** Whether a release passes the Onde assistir filter: in cinemas now, or
 * on one of the services. */
const passesWhere = (
  item: Release,
  today: string,
  where: ReleasesRequest['where'],
) =>
  Effect.gen(function* () {
    if (where === undefined || where.length === 0) return true
    if (where.includes('cinema') && item.date <= today) return true
    const services = where.filter((w): w is number => w !== 'cinema')
    if (services.length === 0) return false
    const offers = yield* (yield* Tmdb).releaseWatchProviders(item.tmdbId)
    return passesServices(
      offers,
      yield* withAliases({ include: new Set(services), exclude: null }),
    )
  })

/** The filters about the viewer, on a release of the Catálogo. */
const passesMarks = (
  item: Release,
  request: ReleasesRequest,
  marks: { seen: ReadonlySet<string>; listed: ReadonlySet<string> },
) => {
  const id = item.filmId
  if (id === null) return false
  if (
    request.seen !== undefined &&
    marks.seen.has(id) !== (request.seen === 'seen')
  )
    return false
  if (
    request.onWatchlist === true &&
    (!marks.listed.has(id) || marks.seen.has(id))
  )
    return false
  return (
    request.minPredicted === undefined ||
    (item.predicted !== null && item.predicted >= request.minPredicted)
  )
}

/** The Lançamentos in the window, by date or by the viewer's Nota prevista
 * (a stable sort: a tie, or no Nota prevista, keeps the date order), with
 * the filters. */
const computeReleases = (
  request: ReleasesRequest,
  viewer: string | undefined,
): Effect.Effect<Releases, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const run = yield* Run
    const films = yield* listedIn(windowOf(request, run.today))
    // Her stored set when it is fresh (#1703), else computed here.
    const stored =
      viewer === undefined ? undefined : yield* freshPredictions(viewer)
    const { items, marks } = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const catalog = yield* inCatalog(db, films)
        const predicted: ReadonlyMap<string, Predicted> =
          viewer === undefined
            ? new Map()
            : (stored?.films ??
              (yield* predictedFor(db, viewer, [...catalog.values()])))
        const all = films.map((film): Release => {
          const filmId = catalog.get(film.tmdbId)?.id ?? null
          const prediction = filmId === null ? undefined : predicted.get(filmId)
          return {
            ...film,
            filmId,
            kind: 'cinema',
            predicted: prediction?.value ?? null,
            confidence: prediction?.confidence ?? null,
            safe: prediction?.safe ?? null,
          }
        })
        const marks =
          viewer === undefined || !asksCatalog(request)
            ? null
            : yield* marksOf(
                db,
                viewer,
                [...catalog.values()].map((film) => film.id),
              )
        return { items: all, marks }
      }),
    )
    const genres = [...new Set(items.flatMap((item) => item.genres))].sort(
      (a, b) => a.localeCompare(b, 'pt'),
    )
    const asked = request.genres ?? []
    const byGenre = items.filter(
      (item) =>
        asked.length === 0 || item.genres.some((g) => asked.includes(g)),
    )
    const placed = yield* Effect.filter(
      byGenre,
      (item) => passesWhere(item, run.today, request.where),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const kept =
      marks === null
        ? placed
        : placed.filter((item) => passesMarks(item, request, marks))
    return {
      items: request.sort === 'predicted' ? kept.toSorted(byPredicted) : kept,
      warnings: yield* run.warnings,
      genres,
      ...(marks !== null && {
        outside: placed.filter((item) => item.filmId === null).length,
      }),
    }
  })

/** The Lançamentos, from the cache of results for the day when the data
 * did not change (#890). A list that warned is never kept. */
export const releases = (
  request: ReleasesRequest,
): Effect.Effect<Releases, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    yield* checkDate('from', request.from)
    yield* checkDate('to', request.to)
    yield* checkFilters(request)
    const viewer =
      request.viewer === undefined && !asksCatalog(request)
        ? undefined
        : (yield* resolvePerson(request.viewer ?? 'dono')).slug
    return yield* cachedRead(
      'releases',
      request,
      {
        perViewer: true,
        scope: { catalog: true, people: viewer === undefined ? [] : [viewer] },
      },
      computeReleases(request, viewer),
    )
  })
