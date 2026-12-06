// `22_titulos` (#466): every known title of a film in `titulos`, and the
// Brazilian one in `filmes.titulo_br`. It runs after the catalog (real or
// the fixture's CSVs), so a source a catalog step already put in `titulos`
// (a fixture row, IMDb's akas of `catalog/akas.ts`) counts too. A new source of Brazilian
// titles is a place in `BR_TITLE_SOURCES`.

import { Effect } from 'effect'
import { TMDB_ALT_BR_TITLE } from '../../catalog/tmdb-extras.ts'
import { TMDB_PT_BR_TITLE } from '../../catalog/tmdb-titles.ts'
import { IMDB_BR_TITLE, IMDB_ORIGINAL_TITLE } from '../../catalog/akas.ts'
import type { Connection } from '../../sqlite/Sqlite.ts'
import type { Step } from './Step.ts'

/** The Fonte of IMDb's primaryTitle (`filmes.titulo`). */
const IMDB_TITLE = 'IMDb'
/** The Fonte of the Wikidata `pt-br` label. */
const WIKIDATA_PT_BR_TITLE = 'Wikidata pt-br'
/** The Fonte of the Wikidata `pt` label, often Portugal's title. */
const WIKIDATA_PT_TITLE = 'Wikidata pt'

/** The sources of the Brazilian title, best first (map #451): TMDB pt-BR,
 * IMDb `title.akas` region BR, the Wikidata `pt-br` label, the `pt` one,
 * then a TMDB BR alternative title (#568). Within a source, the first row it
 * wrote wins. */
const BR_TITLE_SOURCES: ReadonlyArray<string> = [
  TMDB_PT_BR_TITLE,
  IMDB_BR_TITLE,
  WIKIDATA_PT_BR_TITLE,
  WIKIDATA_PT_TITLE,
  TMDB_ALT_BR_TITLE,
]

/** The Wikidata label of each film in `column` of `rotulos_wikidata`, as
 * titles of `source`. */
const wikidataLabels = (db: Connection, column: string, source: string) =>
  db.run(
    `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte)
     SELECT f.id, r.${column}, ? FROM metadados_wikidata m
     JOIN filmes f ON f.id = m.valor
     JOIN rotulos_wikidata r ON r.item = m.item
     WHERE m.propriedade = 'P345' AND r.${column} IS NOT NULL AND trim(r.${column}) <> ''
     ORDER BY f.id, m.item`,
    source,
  )

export const titles: Step = {
  name: '22_titulos',
  load: (db) =>
    Effect.gen(function* () {
      // A catalog without IMDb's original title (the fixture's) has the
      // primary one as original.
      yield* db.run(
        'UPDATE filmes SET titulo_original = titulo WHERE titulo_original IS NULL',
      )
      yield* db.run(
        `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte)
         SELECT id, titulo, ? FROM filmes ORDER BY id`,
        IMDB_TITLE,
      )
      yield* db.run(
        `INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte)
         SELECT id, titulo_original, ? FROM filmes ORDER BY id`,
        IMDB_ORIGINAL_TITLE,
      )
      yield* wikidataLabels(db, 'pt_br', WIKIDATA_PT_BR_TITLE)
      yield* wikidataLabels(db, 'pt', WIKIDATA_PT_TITLE)
      yield* db.run(
        'UPDATE titulos SET chave = search_key(titulo) WHERE chave IS NULL',
      )
      const priority = BR_TITLE_SOURCES.map((_, i) => `WHEN ? THEN ${i}`).join(
        ' ',
      )
      yield* db.run(
        `UPDATE filmes SET titulo_br = (
           SELECT t.titulo FROM titulos t
           WHERE t.filme_id = filmes.id AND t.fonte IN (${BR_TITLE_SOURCES.map(() => '?').join(', ')})
           ORDER BY CASE t.fonte ${priority} END, t.rowid
           LIMIT 1)`,
        ...BR_TITLE_SOURCES,
        ...BR_TITLE_SOURCES,
      )
    }),
}
