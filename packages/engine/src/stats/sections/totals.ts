// Totals (#610): how many films, how long, by how many directors and from
// how many countries. A Reprise adds its runtime again; a film without
// `duracao_min` counts as a film, not in the time, and apart.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num } from '../../sqlite/row.ts'
import { asJson, type FilmSet } from '../film-set.ts'

export interface StatsTotals {
  readonly films: number
  /** Her time watching, in minutes: each film once, each Reprise again. */
  readonly minutes: number
  /** Films of the set without a runtime, outside `minutes`. */
  readonly withoutDuration: number
  readonly directors: number
  readonly countries: number
}

const RUNTIME = `
SELECT coalesce(sum(f.duracao_min), 0) AS minutos,
       count(*) - count(f.duracao_min) AS sem_duracao
FROM json_each(?1) j LEFT JOIN filmes f ON f.id = j.value
`

const ENTITIES = `
SELECT count(DISTINCT entidade_id) AS n FROM arestas
WHERE predicado = ?2 AND filme_id IN (SELECT value FROM json_each(?1))
`

/** One country per film: the País do filme (#1155). */
const COUNTRIES = `
SELECT count(DISTINCT country_id) AS n FROM main_countries
WHERE film_id IN (SELECT value FROM json_each(?1))
`

export const totals = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsTotals, SqliteError> =>
  Effect.gen(function* () {
    const films = asJson(set.films)
    const runtime = yield* db.get(RUNTIME, films)
    const repeats = yield* db.get(RUNTIME, asJson(set.repeats))
    const count = (predicate: string) =>
      Effect.map(db.get(ENTITIES, films, predicate), (row) =>
        row === undefined ? 0 : num(row, 'n'),
      )
    return {
      films: set.films.length,
      minutes:
        (runtime === undefined ? 0 : num(runtime, 'minutos')) +
        (repeats === undefined ? 0 : num(repeats, 'minutos')),
      withoutDuration: runtime === undefined ? 0 : num(runtime, 'sem_duracao'),
      directors: yield* count('diretor'),
      countries: yield* Effect.map(db.get(COUNTRIES, films), (row) =>
        row === undefined ? 0 : num(row, 'n'),
      ),
    }
  })
