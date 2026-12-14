// "The 250 highest IMDb ratings of the Catalog" (#617) and the watchlist
// of the progress.

import { Effect } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { numOrNull, text } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import type { RankingTuning } from '../ranking.ts'

// Each progress item keeps its full counts. Read the display titles of
// just the two previews, in one batch for the whole section (#1693).

export interface ProgressFilm {
  readonly filmId: string
  /** Null for a film the Catálogo no longer has. */
  readonly title: string | null
  readonly year: number | null
  /** In the period's film set, with the same audience as the counts. */
  readonly seen: boolean
}

export const withProgress = <A>(
  db: Connection,
  set: FilmSet,
  groups: readonly { item: A; films: readonly string[] }[],
  maxFilms: number,
) =>
  Effect.gen(function* () {
    const watched = new Set(set.films)
    const previews = groups.map(({ item, films }) => {
      const seen = films.filter((id) => watched.has(id))
      const missing = films.filter((id) => !watched.has(id))
      return {
        item,
        seen: seen.length,
        total: films.length,
        ids: [...missing.slice(0, 10), ...seen.slice(0, maxFilms)],
      }
    })
    const ids = [...new Set(previews.flatMap((p) => p.ids))]
    const rows =
      ids.length === 0
        ? []
        : yield* db.all(
            `SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano
     FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?))`,
            asJson(ids),
          )
    const catalog = new Map(rows.map((row) => [text(row, 'id'), row]))
    return previews.map(({ item, seen, total, ids }) => ({
      ...item,
      seen,
      total,
      titles: ids.map((filmId): ProgressFilm => {
        const row = catalog.get(filmId)
        return {
          filmId,
          seen: watched.has(filmId),
          title: row ? text(row, 'titulo') : null,
          year: row ? numOrNull(row, 'ano') : null,
        }
      }),
    }))
  })

export interface TopRatedProgress {
  readonly seen: number
  readonly titles: readonly ProgressFilm[]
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
  readonly titles: readonly ProgressFilm[]
}

export const TOP_RATED = `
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
  Effect.gen(function* () {
    const films = yield* topRated(db, tuning)
    const result = yield* withProgress(
      db,
      set,
      [{ item: {}, films }],
      tuning.max_films,
    )
    return result[0]!
  })

const WATCHLIST = `
SELECT DISTINCT w.filme_id, NOT EXISTS (
  SELECT 1 FROM ja_vistos j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id
) AS atual
FROM watchlist w WHERE w.pessoa = ?1
  AND NOT EXISTS (SELECT 1 FROM filmes s
    WHERE s.id = w.filme_id AND s.kind = 'show')
ORDER BY w.filme_id
`

/** Her watchlist: each source keeps the list of its latest export (#280),
 * so "listed" is every film on those lists. */
export const watchlistProgress = (
  db: Connection,
  set: FilmSet,
  maxFilms: number,
): Effect.Effect<WatchlistProgress, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(WATCHLIST, set.person)
    const films = rows.map((row) => text(row, 'filme_id'))
    const current = rows.filter((row) => row['atual'] === 1).length
    const result = yield* withProgress(db, set, [{ item: {}, films }], maxFilms)
    const { seen, total, titles } = result[0]!
    return { current, listed: total, seen, titles }
  })
