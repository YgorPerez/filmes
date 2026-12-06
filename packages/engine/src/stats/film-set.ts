// The film set of the Estatísticas (#610, map #586): the period picks the
// films and the viewings a section counts, and every section reads only
// that. All time, the films are her distinct Já vistos and the repeats
// every Reprise she has; a year (#614) or a Lista will pick their own.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'

/** The period a stats page covers. */
export type StatsPeriod = 'all'

export interface FilmSet {
  readonly person: string
  /** Her films in the period, each once. */
  readonly films: ReadonlyArray<string>
  /** The film of each Reprise in the period, once per Reprise. */
  readonly repeats: ReadonlyArray<string>
}

const SEEN = `SELECT DISTINCT filme_id FROM ja_vistos WHERE pessoa = ?1
  ORDER BY filme_id`

const REPEATS = `SELECT filme_id FROM assistidas WHERE pessoa = ?1 AND reprise
  ORDER BY data, filme_id`

/** Her film set for the period. */
export const filmSet = (
  db: Connection,
  person: string,
  _period: StatsPeriod,
): Effect.Effect<FilmSet, SqliteError> =>
  Effect.gen(function* () {
    const ids = (sql: string) =>
      Effect.map(db.all(sql, person), (rows) =>
        rows.map((row) => text(row, 'filme_id')),
      )
    return { person, films: yield* ids(SEEN), repeats: yield* ids(REPEATS) }
  })

/** `films`, bound as one parameter for `IN (SELECT value FROM
 * json_each(?))`. */
export const asJson = (films: ReadonlyArray<string>): string =>
  JSON.stringify(films)
