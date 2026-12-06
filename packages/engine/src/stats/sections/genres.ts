// Genres (#615): the IMDb genres of her films, in Portuguese, as a
// ranking. The key stays the IMDb genre.

import type { Effect } from 'effect'
import { genreInPortuguese } from '../../catalog/genres.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { ranking, type RankingTuning, type StatsRanking } from '../ranking.ts'

const GENRES = `
SELECT DISTINCT filme_id, genero AS chave, genero AS rotulo FROM generos_imdb
WHERE filme_id IN (SELECT value FROM json_each(?2))
`

export const genres = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, GENRES, tuning, genreInPortuguese)
