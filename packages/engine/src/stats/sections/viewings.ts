import { scaleRatingOf, scaleRatings } from './ratings.ts'
import { Effect } from 'effect'
import type { Connection, SqliteError, Row } from '../../sqlite/Sqlite.ts'
import { num, numOrNull, text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import {
  filmRows,
  statsFilm,
  filmSummary,
  type RankingTuning,
  type StatsFilm,
} from '../ranking.ts'
import { displayTitleSql } from '../../catalog/title.ts'
import { pyRound } from '../../compat/number.ts'
import {
  filmListsProgress,
  type ListInView,
  awardsProgress,
  curatedListsProgress,
  type ProgressConfig,
} from '../progress/lists.ts'
import { topRatedProgress, watchlistProgress } from '../progress/catalog.ts'
import { seriesProgress } from '../progress/series.ts'

// Totals (#610): how many films, how long, by how many directors and from
// how many countries. A Reprise adds its runtime again; a film without
// `duracao_min` counts as a film, not in the time, and apart.

export interface StatsTotals {
  readonly films: number
  /** Her time watching, in minutes: each film once, each Reprise again. */
  readonly minutes: number
  /** Films of the set without a runtime, outside `minutes`. */
  readonly withoutDuration: number
  readonly directors: number
  readonly countries: number
}

const RUNTIME = `
SELECT coalesce(sum(f.duracao_min), 0) AS minutos,
       count(*) - count(f.duracao_min) AS sem_duracao
FROM json_each(?1) j LEFT JOIN filmes f ON f.id = j.value
`

const ENTITIES = `
SELECT count(DISTINCT entidade_id) AS n FROM arestas
WHERE predicado = ?2 AND filme_id IN (SELECT value FROM json_each(?1))
`

/** One country per film: the País do filme (#1155). */
const COUNTRIES = `
SELECT count(DISTINCT country_id) AS n FROM main_countries
WHERE film_id IN (SELECT value FROM json_each(?1))
`

export const totals = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsTotals, SqliteError> =>
  Effect.gen(function* () {
    const films = asJson(set.films)
    const runtime = yield* db.get(RUNTIME, films)
    const repeats = yield* db.get(RUNTIME, asJson(set.repeats))
    const count = (predicate: string) =>
      Effect.map(db.get(ENTITIES, films, predicate), (row) =>
        row === undefined ? 0 : num(row, 'n'),
      )
    return {
      films: set.films.length,
      minutes:
        (runtime === undefined ? 0 : num(runtime, 'minutos')) +
        (repeats === undefined ? 0 : num(repeats, 'minutos')),
      withoutDuration: runtime === undefined ? 0 : num(runtime, 'sem_duracao'),
      directors: yield* count('diretor'),
      countries: yield* Effect.map(db.get(COUNTRIES, films), (row) =>
        row === undefined ? 0 : num(row, 'n'),
      ),
    }
  })

// Decades (#610): her films of the set per decade of release, the oldest
// first, with the mean of her Escala's Notas on them. A film without a
// year is in no decade.

export interface StatsDecade {
  /** Its first year: 1990 for the 1990s. */
  readonly decade: number
  readonly films: number
  /** How many of them she rated. */
  readonly rated: number
  /** The mean of those Notas on 1 to 10; null when she rated none. */
  readonly mean: number | null
  readonly titles: ReadonlyArray<StatsFilm>
}

export const decades = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<ReadonlyArray<StatsDecade>, SqliteError> =>
  Effect.map(filmRows(db, set), (rows) => {
    const groups = new Map<number, StatsFilm[]>()
    for (const row of rows) {
      const film = statsFilm(row)
      if (film.year === null) continue
      const decade = Math.floor(film.year / 10) * 10
      const films = groups.get(decade) ?? []
      films.push(film)
      groups.set(decade, films)
    }
    return [...groups]
      .toSorted(([a], [b]) => a - b)
      .map(([decade, films]) => ({
        decade,
        ...filmSummary(films, tuning.max_films),
      }))
  })

// Most watched films (#615): her films of the set she watched more than
// once, by viewings: each film once and each Reprise of the set again,
// as `totals` counts the time. The most viewings first, then the title.

export interface WatchedFilm extends StatsFilm {
  readonly viewings: number
}

const MOST_WATCHED = (set: FilmSet) => `
SELECT j.value AS filme_id, ${displayTitleSql('f')} AS titulo, f.ano,
       ${scaleRatingOf(set, 'j.value')} AS nota, 1 + count(*) AS vezes
FROM json_each(?3) j
LEFT JOIN filmes f ON f.id = j.value
WHERE j.value IN (SELECT value FROM json_each(?2))
GROUP BY j.value
ORDER BY vezes DESC, coalesce(${displayTitleSql('f')}, j.value)
LIMIT ?4
`

export const mostWatchedFilms = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<ReadonlyArray<WatchedFilm>, SqliteError> =>
  Effect.map(
    db.all(
      MOST_WATCHED(set),
      set.person,
      asJson(set.films),
      asJson(set.repeats),
      tuning.top,
    ),
    (rows) =>
      rows.map((row) => ({ ...statsFilm(row), viewings: num(row, 'vezes') })),
  )

// Her Notas against the crowd (#616): each Nota of her Escala on 1 to 10
// minus the film's IMDb rating, the community average of Letterboxd's
// "rated higher / lower". A film without an IMDb rating is out.

export interface CrowdFilm {
  readonly film: string
  readonly title: string
  readonly year: number | null
  /** Her Nota on 1 to 10. */
  readonly rating: number
  readonly imdb: number
  /** `rating − imdb`, to one place. */
  readonly difference: number
}

export interface StatsCrowd {
  /** Her rated films that have an IMDb rating. */
  readonly count: number
  /** The mean difference; null without such films. */
  readonly mean: number | null
  /** The share of them she rated above IMDb (0 to 1); null without any. */
  readonly shareAbove: number | null
  /** Up to `[stats] top`, the largest difference first. */
  readonly mostAbove: ReadonlyArray<CrowdFilm>
  /** Up to `[stats] top`, the most negative difference first. */
  readonly mostBelow: ReadonlyArray<CrowdFilm>
}

const CROWD = (set: FilmSet) => `
SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano, f.nota_imdb, r.nota
FROM (${scaleRatings(set)}) r JOIN filmes f ON f.id = r.filme_id
WHERE f.nota_imdb IS NOT NULL
`

const crowdFilm = (row: Row): CrowdFilm => {
  const rating = num(row, 'nota') * 2
  const imdb = num(row, 'nota_imdb')
  return {
    film: text(row, 'id'),
    title: text(row, 'titulo'),
    year: numOrNull(row, 'ano'),
    rating,
    imdb,
    difference: pyRound(rating - imdb, 1),
  }
}

/** The larger `sign × difference` first, then by title. */
const ranked = (films: ReadonlyArray<CrowdFilm>, sign: 1 | -1, top: number) =>
  films
    .filter((f) => sign * f.difference > 0)
    .toSorted(
      (a, b) =>
        sign * (b.difference - a.difference) ||
        a.title.localeCompare(b.title, 'pt-BR'),
    )
    .slice(0, top)

const summary = (films: ReadonlyArray<CrowdFilm>, top: number): StatsCrowd => {
  const count = films.length
  const sum = films.reduce((total, f) => total + (f.rating - f.imdb), 0)
  const above = films.filter((f) => f.difference > 0).length
  return {
    count,
    mean: count === 0 ? null : sum / count,
    shareAbove: count === 0 ? null : above / count,
    mostAbove: ranked(films, 1, top),
    mostBelow: ranked(films, -1, top),
  }
}

export const crowd = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsCrowd, SqliteError> =>
  Effect.map(db.all(CROWD(set), set.person, asJson(set.films)), (rows) =>
    summary(rows.map(crowdFilm), tuning.top),
  )

// Progress (#617): Letterboxd's "n of N" for her set. The official lists
// (curated lists, the top awards' winners, the highest IMDb ratings of the
// Catalog), the Séries de filmes she started and her watchlist.

export const progress = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  config: ProgressConfig,
  filmLists: ReadonlyArray<ListInView>,
) =>
  Effect.all(
    {
      lists: curatedListsProgress(db, set, config, tuning.max_films),
      awards: awardsProgress(db, set, config, tuning.max_films),
      topRated: topRatedProgress(db, set, tuning),
      series: seriesProgress(db, set, tuning.max_films),
      watchlist: watchlistProgress(db, set, tuning.max_films),
      filmLists: filmListsProgress(db, set, filmLists, tuning.max_films),
    },
    { concurrency: 'unbounded' },
  )
