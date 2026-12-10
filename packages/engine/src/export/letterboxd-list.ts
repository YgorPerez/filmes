// One of her Listas as the CSV Letterboxd's list importer reads
// (letterboxd.com/about/importing-data, #1301): imdbID, by which Letterboxd
// finds each film, Title and Year from the Catálogo, the note of the film
// in the Review column, which the importer keeps as the entry's note, and,
// on a numbered Lista, its Position first. The films in her order.
//
// The Lista is read as `listGet` reads it: one the viewer may not see is
// `not_found`, as one that does not exist.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { listGet } from '../social/lists.ts'
import type { Viewer } from '../social/visibility.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { letterboxdRow } from './csv.ts'
import { integer, text } from './file.ts'

export interface FilmListExportInput {
  /** The Lista's id. */
  readonly id: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
}

export interface FilmListExport {
  readonly id: string
  readonly title: string
  /** How many films went into the file. */
  readonly films: number
  /** The file, as UTF-8 text. */
  readonly content: string
}

const CATALOG = `
SELECT id, titulo AS title, ano AS year FROM filmes
WHERE id IN (SELECT value FROM json_each(?))
`

/** The Lista `id` as Letterboxd's list CSV. */
export const exportFilmList = (
  input: FilmListExportInput,
): Effect.Effect<
  FilmListExport,
  EngineError | SqliteError,
  DataStore | Sqlite | Environment
> =>
  Effect.gen(function* () {
    const list = yield* listGet(input)
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) =>
      db.all(CATALOG, JSON.stringify(list.items.map((i) => i.film))),
    )
    const catalog = new Map(rows.map((row) => [text(row['id']), row]))
    const header = ['imdbID', 'Title', 'Year', 'Review']
    let content = letterboxdRow(list.ranked ? ['Position', ...header] : header)
    list.items.forEach((item, index) => {
      const row = catalog.get(item.film)
      const fields = [
        item.film,
        text(row?.['title']),
        integer(row?.['year']),
        item.note ?? '',
      ]
      content += letterboxdRow(
        list.ranked ? [String(index + 1), ...fields] : fields,
      )
    })
    return {
      id: list.id,
      title: list.title,
      films: list.items.length,
      content,
    }
  })
