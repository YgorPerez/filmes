// Decades (#610): her films of the set per decade of release, the oldest
// first, with the mean of her Escala's Notas on them. A film without a
// year is in no decade.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import {
  filmRows,
  statsFilm,
  filmSummary,
  type RankingTuning,
  type StatsFilm,
} from '../ranking.ts'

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
