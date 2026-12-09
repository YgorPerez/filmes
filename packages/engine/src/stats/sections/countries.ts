// Countries (#615): the País do filme of each of her films (#1155, one
// country per film), as a ranking.

import type { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { ranking, type RankingTuning, type StatsRanking } from '../ranking.ts'

const COUNTRIES = `
SELECT m.film_id AS filme_id, e.id AS chave, e.rotulo
FROM main_countries m JOIN entidades e ON e.id = m.country_id
WHERE m.film_id IN (SELECT value FROM json_each(?2))
`

export const countries = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, COUNTRIES, tuning)
