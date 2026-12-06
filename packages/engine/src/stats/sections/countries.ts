// Countries (#615): the countries of origin of her films (`pais`, P495),
// as a ranking.

import type { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { ranking, type RankingTuning, type StatsRanking } from '../ranking.ts'

const COUNTRIES = `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = 'pais'
  AND a.filme_id IN (SELECT value FROM json_each(?2))
`

export const countries = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, COUNTRIES, tuning)
