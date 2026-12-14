// Ratings spread (#610): her Notas on the films of the set, on 1 to 10 in
// steps of 1, with their count and mean. Only the Notas of her Escala
// (Tipo nota, in force, not pairwise), as the Análise do gosto reads them.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num } from '../../sqlite/row.ts'
import { asJson, IS_SHOW, type FilmSet } from '../film-set.ts'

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
  /** Her Escala's Notas of Séries de TV, out of this count: all time and
   * unnarrowed only, so the page can say why the other screens, which count
   * every Nota, count more (#1106); 0 otherwise. */
  readonly showRatings: number
}

/** Her Escala's Notas of the set, 0,5 to 5. */
const SCALE_RATINGS = `SELECT filme_id, nota FROM notas_vigentes
  WHERE pessoa = ?1 AND tipo = 'nota' AND NOT par_a_par
    AND filme_id IN (SELECT value FROM json_each(?2))`

/** The Fatos of her private Diário entries and "só eu" app watches
 * (#1742). */
const PRIVATE_DIARY = `SELECT fato_id FROM diary_entries
  WHERE visibility = 'private'
  UNION ALL SELECT fato_id FROM watch_notes WHERE visibility = 'private'`

/** The same without her private Diário entries: the Nota in force among
 * the others, as `notas_vigentes` picks it. */
const PUBLIC_SCALE_RATINGS = `SELECT filme_id, nota FROM (
    SELECT filme_id, nota, tipo, par_a_par, row_number() OVER (
      PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM notas WHERE pessoa = ?1 AND fato_id NOT IN (${PRIVATE_DIARY})
  ) WHERE ordem = 1 AND tipo = 'nota' AND NOT par_a_par
    AND filme_id IN (SELECT value FROM json_each(?2))`

/** Her Escala's Notas of Séries de TV as `scaleRatings` picks them, over
 * no set: the count Avaliar and Meu gosto add to the films' (#1106). */
const SHOW_RATINGS = `SELECT count(*) AS n FROM notas_vigentes
  WHERE pessoa = ?1 AND tipo = 'nota' AND NOT par_a_par AND ${IS_SHOW}`

const PUBLIC_SHOW_RATINGS = `SELECT count(*) AS n FROM (
    SELECT filme_id, tipo, par_a_par, row_number() OVER (
      PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM notas WHERE pessoa = ?1 AND fato_id NOT IN (${PRIVATE_DIARY})
  ) WHERE ordem = 1 AND tipo = 'nota' AND NOT par_a_par AND ${IS_SHOW}`

/** Her Escala's Notas of the set as its audience may see them, with her slug
 * bound as `?1` and the films as `?2`. */
export const scaleRatings = (set: Pick<FilmSet, 'audience'>): string =>
  set.audience === 'self' ? SCALE_RATINGS : PUBLIC_SCALE_RATINGS

/** Her Escala's Nota of the film `film` (a column of the outer query), as
 * `audience` may see it, 0,5 to 5, or NULL: the Nota in force of the film,
 * as `scaleRatings` picks it, read through the index on (pessoa,
 * filme_id). A section that joins her Notas to many rows reads them this
 * way: the join to `scaleRatings` read every Nota of hers again for each
 * row, its subquery having no index (#1085). */
export const scaleRatingOf = (
  set: Pick<FilmSet, 'audience'>,
  film: string,
): string => `(SELECT CASE WHEN n.tipo = 'nota' AND NOT n.par_a_par
                    THEN n.nota END
  FROM notas n WHERE n.pessoa = ?1 AND n.filme_id = ${film}${
    set.audience === 'self' ? '' : ` AND n.fato_id NOT IN (${PRIVATE_DIARY})`
  }
  ORDER BY n.data DESC, n.fato_id LIMIT 1)`

/** A Nota of 0,5 to 5 on 1 to 10. */
const outOfTen = (rating: number): number =>
  Math.min(10, Math.max(1, Math.round(rating * 2)))

export const ratings = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsRatings, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(scaleRatings(set), set.person, asJson(set.films))
    const showRatings =
      set.year === null && set.within === null
        ? num(
            (yield* db.all(
              set.audience === 'self' ? SHOW_RATINGS : PUBLIC_SHOW_RATINGS,
              set.person,
            ))[0]!,
            'n',
          )
        : 0
    const notes = rows.map((row) => outOfTen(num(row, 'nota')))
    if (notes.length === 0)
      return { count: 0, mean: null, buckets: [], showRatings }
    const buckets = Array.from({ length: 10 }, (_, i) => ({
      rating: i + 1,
      count: notes.filter((n) => n === i + 1).length,
    }))
    const sum = notes.reduce((total, n) => total + n, 0)
    return {
      count: notes.length,
      mean: sum / notes.length,
      buckets,
      showRatings,
    }
  })
