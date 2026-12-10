// The Lançamentos [releases] (#640): what just came out or is coming out in
// Brazil, from TMDB's now playing and upcoming lists for region BR (cached a
// day), within 30 days before `Today` and 90 after it. A film the Catálogo
// has carries its tconst and, for a viewer, her Nota prevista; one it does
// not still shows, with TMDB's title, poster and date. No Evidence, no Fato.
// Without TMDB, the list is empty and the request warns.

import { resolvePanel } from '../recommendation/panel.ts'
import { Effect } from 'effect'
import { cachedRead } from '../runtime/ResultCache.ts'
import { pyRound } from '../compat/index.ts'
import { resolvePerson } from '../people/people.ts'
import { readRatingScale } from '../people/rating-scale.ts'
import { catalogFilm, type Candidate } from '../recommendation/candidates.ts'
import type { Round } from '../recommendation/signals/Signal.ts'
import { predictRatings } from '../recommendation/taste-neighbors.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { posterUrl, Tmdb, type ReleaseList } from '../sources/Tmdb.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'

/** The window around `Today`, in days. */
export const RELEASES_BEFORE = 30
export const RELEASES_AFTER = 90

export type ReleaseSort = 'date' | 'predicted'

export interface ReleasesRequest {
  /** The Pessoa whose Nota prevista the Catálogo's films carry. */
  readonly viewer?: string
  /** `YYYY-MM-DD`, narrowing the window, never widening it. */
  readonly from?: string
  readonly to?: string
  /** By date (the default), or by her Nota prevista, highest first. */
  readonly sort?: ReleaseSort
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
}

export interface Releases {
  readonly items: ReadonlyArray<Release>
  readonly warnings: ReadonlyArray<string>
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
}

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

/** The viewer's Nota prevista on each of `films`, by tconst, as the
 * Recomendação gives it. */
const predictedFor = (
  db: Connection,
  viewer: string,
  films: ReadonlyArray<Candidate>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const round: Round = {
      db,
      weights,
      today: run.today,
      candidates: new Map(films.map((film) => [film.id, film])),
      attendees: [viewer],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[viewer, yield* readRatingScale(db, viewer, weights)]]),
    }
    const predictions = yield* predictRatings(round, viewer)
    return new Map(
      [...predictions].map(([id, p]) => [id, pyRound(p.value, 2)] as const),
    )
  })

const byPredicted = (a: Release, b: Release) =>
  (b.predicted ?? -Infinity) - (a.predicted ?? -Infinity)

/** The Lançamentos in the window, by date or by the viewer's Nota prevista
 * (a stable sort: a tie, or no Nota prevista, keeps the date order). */
const computeReleases = (
  request: ReleasesRequest,
): Effect.Effect<Releases, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    yield* checkDate('from', request.from)
    yield* checkDate('to', request.to)
    const viewer =
      request.viewer === undefined
        ? undefined
        : (yield* resolvePerson(request.viewer)).slug
    const run = yield* Run
    const films = yield* listedIn(windowOf(request, run.today))
    const items = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const catalog = yield* inCatalog(db, films)
        const predicted =
          viewer === undefined
            ? new Map<string, number>()
            : yield* predictedFor(db, viewer, [...catalog.values()])
        return films.map((film): Release => {
          const filmId = catalog.get(film.tmdbId)?.id ?? null
          return {
            ...film,
            filmId,
            kind: 'cinema',
            predicted: filmId === null ? null : (predicted.get(filmId) ?? null),
          }
        })
      }),
    )
    return {
      items: request.sort === 'predicted' ? items.toSorted(byPredicted) : items,
      warnings: yield* run.warnings,
    }
  })

/** The Lançamentos, from the cache of results for the day when the data
 * did not change (#890). A list that warned is never kept. */
export const releases = (
  request: ReleasesRequest,
): Effect.Effect<Releases, EngineError | SqliteError, EngineServices | Run> =>
  cachedRead('releases', request, { perViewer: true }, computeReleases(request))
