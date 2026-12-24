import { Effect } from 'effect'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

/** The ISO 639-1 codes of a title's original languages (`de`), for the
 * resolver to look for the original audio (#2702); empty when the Catálogo
 * does not know them. */
export const originalLanguages = (film: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT DISTINCT lower(codigo) AS code FROM idiomas_originais
           WHERE filme_id = ? AND codigo IS NOT NULL ORDER BY code`,
          film,
        ),
        (rows) => rows.map((row) => text(row, 'code')),
      ),
    ),
  )
