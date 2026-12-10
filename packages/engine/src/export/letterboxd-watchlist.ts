// Her Watchlist as the CSV Letterboxd's watchlist importer reads
// (letterboxd.com/about/importing-data, #1301): the films on her current
// Watchlist, of any source (the latest import of each, the Lista do
// filmes), without the ones she saw, as Só das listas reads it. One row per
// film: imdbID, by which Letterboxd finds it, and Title and Year from the
// Catálogo, blank outside it. The latest entry first.

import { Effect } from 'effect'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { letterboxdRow } from './csv.ts'
import { integer, text, type FileWriter } from './file.ts'

const HEADER = ['imdbID', 'Title', 'Year'] as const

const FILMS = `
SELECT w.filme_id AS film, f.id AS in_catalog, f.titulo AS title, f.ano AS year,
       max(w.data) AS listed
FROM watchlist w LEFT JOIN filmes f ON f.id = w.filme_id
WHERE w.pessoa = ?1
  AND NOT EXISTS (
      SELECT 1 FROM ja_vistos j WHERE j.pessoa = ?1 AND j.filme_id = w.filme_id)
GROUP BY w.filme_id
ORDER BY listed DESC, w.filme_id
`

/** The current Watchlist of the Pessoa with this slug, without what she
 * saw. */
export const letterboxdWatchlistFile: FileWriter = (slug) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) => db.all(FILMS, slug))
    let content = letterboxdRow(HEADER)
    let outsideCatalog = 0
    for (const row of rows) {
      if (row['in_catalog'] === null) outsideCatalog++
      content += letterboxdRow([
        text(row['film']),
        text(row['title']),
        integer(row['year']),
      ])
    }
    return { ratings: 0, films: rows.length, outsideCatalog, content }
  })
