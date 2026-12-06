// Languages (#615): the original languages of her films (P364, as the
// language Restrição reads them), as a ranking.

import type { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { ranking, type RankingTuning, type StatsRanking } from '../ranking.ts'

const LANGUAGES = `
SELECT filme_id, idioma_id AS chave, min(rotulo) AS rotulo
FROM idiomas_originais
WHERE filme_id IN (SELECT value FROM json_each(?2))
GROUP BY filme_id, idioma_id
`

export const languages = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, LANGUAGES, tuning)
