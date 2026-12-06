// Most watched films (#615): her films of the set she watched more than
// once, by viewings: each film once and each Reprise of the set again,
// as `totals` counts the time. The most viewings first, then the title.

import { Effect } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'
import { statsFilm, type RankingTuning, type StatsFilm } from '../ranking.ts'
import { scaleRatings } from './ratings.ts'

export interface WatchedFilm extends StatsFilm {
  readonly viewings: number
}

const MOST_WATCHED = (set: FilmSet) => `
SELECT j.value AS filme_id, ${displayTitleSql('f')} AS titulo, f.ano, r.nota, 1 + count(*) AS vezes
FROM json_each(?3) j
LEFT JOIN filmes f ON f.id = j.value
LEFT JOIN (${scaleRatings(set)}) r ON r.filme_id = j.value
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
