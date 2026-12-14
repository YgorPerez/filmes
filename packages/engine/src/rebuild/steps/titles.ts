// `22_titulos` (#466): every known title of a film in `titulos`, and the
// Brazilian one in `filmes.titulo_br`. It runs after the catalog (real or
// the fixture's CSVs), so a source a catalog step already put in `titulos`
// (a fixture row, IMDb's akas of `catalog/akas.ts`) counts too. A new source of Brazilian
// titles is a place in `BR_TITLE_SOURCES`.

import { Effect } from 'effect'
import { loadTmdbTitles, TMDB_PT_BR_TITLE } from '../../catalog/tmdb-titles.ts'
import { TMDB_TITLES, TMDB_EXTRAS } from '../../catalog/versions.ts'
import { Environment } from '../../runtime/Environment.ts'
import { pinnedDumps } from './catalog.ts'
import type { Step } from './Step.ts'
import { loadTmdbExtras, TMDB_ALT_BR_TITLE } from '../../catalog/tmdb-extras.ts'
import { IMDB_BR_TITLE, IMDB_ORIGINAL_TITLE } from '../../catalog/akas.ts'
import type { Connection } from '../../sqlite/Sqlite.ts'
import { ENTITY_LINKS } from '../../catalog/search.ts'
import { LINK_PREDICATE } from '../../sqlite/vocabulary.ts'

// `21_titulos_tmdb` (#468): the TMDB pt-BR titles `update` prefetched for
// the Candidatos go into `titulos` before `22_titulos` picks the Brazilian
// title, where their Fonte comes first. A catalog of ready tables (the
// fixture's) has no dumps and skips it.

export const tmdbTitles: Step = {
  name: '21_titulos_tmdb',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadTmdbTitles(db, catalog, dumps.get(TMDB_TITLES))
    }),
}

// `21_extras_tmdb` (#568): the TMDB extras `update` prefetched for the
// Candidatos go into `tmdb_extras`, their BR certification into
// `classificacoes` (before `60_faixas_etarias` converts it) and their BR
// alternative titles into `titulos` (before `22_titulos` picks the
// Brazilian title), and their keywords, recommendations and collection
// (#1403) into tables of their own. A catalog of ready tables (the fixture's) has no dumps
// and skips it.

export const tmdbExtras: Step = {
  name: '21_extras_tmdb',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadTmdbExtras(db, catalog, dumps.get(TMDB_EXTRAS))
    }),
}

// `22_chaves_de_titulo`: each film's title folded as the search folds it
// (`search_key`), so the Galeria sorts by title through an index (#554).
// A column, not an index on the expression: a plain SQLite client can
// still write `filmes` without the engine's functions.

export const titleKeys: Step = {
  name: '22_chaves_de_titulo',
  load: (db) =>
    Effect.asVoid(
      db.run('UPDATE filmes SET chave_titulo = search_key(titulo)'),
    ),
}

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

// `23_busca` (#469): the Catálogo search's tables. Each distinct key of a
// film's titles in `titulos` (with its votes and year, for the order) and
// each entity label's key, by search kind with how many films it links,
// each under a trigram index. It runs after
// `22_titulos`, so every title source a step put there is searched.

export const searchIndex: Step = {
  name: '23_busca',
  load: (db) =>
    Effect.gen(function* () {
      yield* db.run(
        `INSERT INTO titulos_busca (filme_id, chave, votos, ano)
         SELECT DISTINCT t.filme_id, t.chave, f.votos, f.ano FROM titulos t
         JOIN filmes f ON f.id = t.filme_id
         WHERE t.chave <> '' ORDER BY t.filme_id, t.chave`,
      )
      for (const [kind, links] of Object.entries(ENTITY_LINKS))
        yield* db.run(
          `INSERT INTO rotulos_busca (entidade_id, tipo, chave, filmes)
           SELECT e.id, ?, search_key(e.rotulo), count(DISTINCT a.filme_id)
           FROM entidades e JOIN arestas a ON a.entidade_id = e.id
           WHERE a.predicado IN (SELECT value FROM json_each(?))
           GROUP BY e.id ORDER BY e.id`,
          kind,
          JSON.stringify(links.map((link) => LINK_PREDICATE[link])),
        )
      for (const fts of ['titulos_busca_fts', 'rotulos_busca_fts'])
        yield* db.run(`INSERT INTO ${fts} (${fts}) VALUES ('rebuild')`)
    }),
}
