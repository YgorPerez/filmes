// Decades (#610): her films of the set per decade of release, the oldest
// first, with the mean of her Escala's Notas on them. A film without a
// year is in no decade.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num, numOrNull } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import { scaleRatingOf } from './ratings.ts'

export interface StatsDecade {
  /** Its first year: 1990 for the 1990s. */
  readonly decade: number
  readonly films: number
  /** How many of them she rated. */
  readonly rated: number
  /** The mean of those Notas on 1 to 10; null when she rated none. */
  readonly mean: number | null
}

const DECADES = (set: FilmSet) => `
SELECT decada, count(*) AS filmes, count(nota) AS notas, avg(nota) AS media
FROM (
  SELECT f.ano / 10 * 10 AS decada, ${scaleRatingOf(set, 'j.value')} AS nota
  FROM json_each(?2) j
  JOIN filmes f ON f.id = j.value
  WHERE f.ano IS NOT NULL
)
GROUP BY decada ORDER BY decada
`

export const decades = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<ReadonlyArray<StatsDecade>, SqliteError> =>
  Effect.map(db.all(DECADES(set), set.person, asJson(set.films)), (rows) =>
    rows.map((row) => {
      const mean = numOrNull(row, 'media')
      return {
        decade: num(row, 'decada'),
        films: num(row, 'filmes'),
        rated: num(row, 'notas'),
        mean: mean === null ? null : mean * 2,
      }
    }),
  )
