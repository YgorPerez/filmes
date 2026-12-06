// Crew (#615): the directors, cast, writers, cinematographers, producers,
// composers and studios of her films, each a ranking. The cast is read as
// the content path reads it: an actor outside the film's first 3 IMDb
// credits does not count, unless IMDb credits no one on the film.

import { Effect } from 'effect'
import { TOP_BILLED } from '../../people/taste-analysis.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { FilmSet } from '../film-set.ts'
import { ranking, type RankingTuning, type StatsRanking } from '../ranking.ts'

export interface StatsCrew {
  readonly directors: StatsRanking
  readonly cast: StatsRanking
  readonly writers: StatsRanking
  readonly cinematographers: StatsRanking
  readonly producers: StatsRanking
  readonly composers: StatsRanking
  readonly studios: StatsRanking
}

const edges = (predicate: string, filter = '') => `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = '${predicate}'
  AND a.filme_id IN (SELECT value FROM json_each(?2))${filter}
`

export const crew = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsCrew, SqliteError> => {
  const rank = (predicate: string, filter?: string) =>
    ranking(db, set, edges(predicate, filter), tuning)
  return Effect.all({
    directors: rank('diretor'),
    cast: rank('elenco', ` AND ${TOP_BILLED}`),
    writers: rank('roteiro'),
    cinematographers: rank('fotografia'),
    producers: rank('produtor'),
    composers: rank('musica'),
    studios: rank('estudio'),
  })
}
