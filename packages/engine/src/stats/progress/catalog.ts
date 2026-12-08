// "The 250 highest IMDb ratings of the Catalog" (#617) and the watchlist
// of the progress.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num, text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import type { RankingTuning } from '../ranking.ts'

export interface TopRatedProgress {
  readonly seen: number
  /** `[stats] top_rated_size`, or fewer when the Catalog has fewer. */
  readonly total: number
}

export interface WatchlistProgress {
  /** Films on her watchlist now, not Já visto. */
  readonly current: number
  /** Films on the watchlists kept, seen or not. */
  readonly listed: number
  /** How many of those are in the set. */
  readonly seen: number
}

const TOP_RATED = `
SELECT id FROM filmes
WHERE kind = 'film' AND votos >= ?1 AND nota_imdb IS NOT NULL
ORDER BY nota_imdb DESC, votos DESC, id
LIMIT ?2
`

/** The films of the list, from the Catálogo alone: kept for as long as
 * the database file is the same (`Connection.memo`, #1085), since the
 * query reads every row of `filmes`. */
const topRated = (
  db: Connection,
  tuning: RankingTuning,
): Effect.Effect<ReadonlyArray<string>, SqliteError> =>
  db.memo(
    `stats-top-rated:${tuning.top_rated_min_votes}:${tuning.top_rated_size}`,
    Effect.map(
      db.all(TOP_RATED, tuning.top_rated_min_votes, tuning.top_rated_size),
      (rows) => rows.map((row) => text(row, 'id')),
    ),
  )

/** The highest IMDb ratings among the films with `[stats]
 * top_rated_min_votes` votes, ties by votes. */
export const topRatedProgress = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<TopRatedProgress, SqliteError> =>
  Effect.map(topRated(db, tuning), (films) => {
    const seen = new Set(set.films)
    return {
      seen: films.filter((film) => seen.has(film)).length,
      total: films.length,
    }
  })

const WATCHLIST = `
SELECT count(DISTINCT w.filme_id) AS listados,
       count(DISTINCT CASE WHEN w.filme_id IN (SELECT value FROM json_each(?2))
                           THEN w.filme_id END) AS vistos,
       count(DISTINCT CASE WHEN NOT EXISTS (
                SELECT 1 FROM ja_vistos j
                WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id)
                           THEN w.filme_id END) AS atuais
FROM watchlist w WHERE w.pessoa = ?1
  AND NOT EXISTS (SELECT 1 FROM filmes s
    WHERE s.id = w.filme_id AND s.kind = 'show')
`

/** Her watchlist: each source keeps the list of its latest export (#280),
 * so "listed" is every film on those lists. */
export const watchlistProgress = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<WatchlistProgress, SqliteError> =>
  Effect.map(db.get(WATCHLIST, set.person, asJson(set.films)), (row) => ({
    current: row === undefined ? 0 : num(row, 'atuais'),
    listed: row === undefined ? 0 : num(row, 'listados'),
    seen: row === undefined ? 0 : num(row, 'vistos'),
  }))
