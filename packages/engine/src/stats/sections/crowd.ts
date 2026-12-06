// Her Notas against the crowd (#616): each Nota of her Escala on 1 to 10
// minus the film's IMDb rating, the community average of Letterboxd's
// "rated higher / lower". A film without an IMDb rating is out.

import { Effect } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import { pyRound } from '../../compat/number.ts'
import type { Connection, Row, SqliteError } from '../../sqlite/Sqlite.ts'
import { num, numOrNull, text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import type { RankingTuning } from '../ranking.ts'
import { scaleRatings } from './ratings.ts'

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
