// Ratings spread (#610): her Notas on the films of the set, on 1 to 10 in
// steps of 1, with their count and mean. Only the Notas of her Escala
// (Tipo nota, in force, not pairwise), as the Análise do gosto reads them.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'

export interface RatingBucket {
  /** 1 to 10. */
  readonly rating: number
  readonly count: number
}

export interface StatsRatings {
  readonly count: number
  /** The mean on 1 to 10; null without Notas. */
  readonly mean: number | null
  /** One per rating from 1 to 10; none without Notas. */
  readonly buckets: ReadonlyArray<RatingBucket>
}

/** Her Escala's Notas of the set, 0,5 to 5. */
export const SCALE_RATINGS = `SELECT filme_id, nota FROM notas_vigentes
  WHERE pessoa = ?1 AND tipo = 'nota' AND NOT par_a_par
    AND filme_id IN (SELECT value FROM json_each(?2))`

/** A Nota of 0,5 to 5 on 1 to 10. */
const outOfTen = (rating: number): number =>
  Math.min(10, Math.max(1, Math.round(rating * 2)))

export const ratings = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsRatings, SqliteError> =>
  Effect.map(db.all(SCALE_RATINGS, set.person, asJson(set.films)), (rows) => {
    const notes = rows.map((row) => outOfTen(num(row, 'nota')))
    if (notes.length === 0) return { count: 0, mean: null, buckets: [] }
    const buckets = Array.from({ length: 10 }, (_, i) => ({
      rating: i + 1,
      count: notes.filter((n) => n === i + 1).length,
    }))
    const sum = notes.reduce((total, n) => total + n, 0)
    return { count: notes.length, mean: sum / notes.length, buckets }
  })
