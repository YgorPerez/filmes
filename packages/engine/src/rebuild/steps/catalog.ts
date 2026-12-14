import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { loadAkas } from '../../catalog/akas.ts'
import { loadCast } from '../../catalog/cast.ts'
import { loadGraph } from '../../catalog/graph.ts'
import { loadImdb } from '../../catalog/imdb.ts'
import { loadReview } from '../../catalog/review.ts'
import { readVersions, type Dumps } from '../../catalog/versions.ts'
import type { EngineError } from '../../runtime/EngineError.ts'
import { Environment } from '../../runtime/Environment.ts'
import type { Connection } from '../../sqlite/Sqlite.ts'
import type { Step } from './Step.ts'
import { loadSubgenres } from '../../catalog/subgenres.ts'
import {
  CLASSIND_PROPERTIES,
  convertRating,
  ratingAge,
} from '../../catalog/age-rating.ts'
import { text } from '../../sqlite/row.ts'

// `11_catalogo_real`: the catalog dumps pinned in the versions manifest
// (IMDb, Wikidata, GroupLens), read when the catalog folder has no
// `filmes.csv` (a folder of ready tables, the fixture's, goes through
// `20_tabelas_csv` instead).

/** The checked manifest of each rebuild, so `12_subgeneros` does not hash
 * the gigabytes of dumps a second time (Python read it twice). */
const checked = new WeakMap<Connection, Dumps>()

/** The pinned dumps, or `undefined` for a catalog of ready tables. */
export const pinnedDumps = (
  db: Connection,
): Effect.Effect<Dumps | undefined, EngineError, Environment> =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const catalog = yield* environment.path('catalog')
    if (existsSync(join(catalog, 'filmes.csv'))) return undefined
    const known = checked.get(db)
    if (known !== undefined) return known
    const dumps = yield* readVersions(
      yield* environment.path('versions'),
      catalog,
    )
    checked.set(db, dumps)
    return dumps
  })

export const realCatalog: Step = {
  name: '11_catalogo_real',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadImdb(db, catalog, dumps)
      yield* loadGraph(db, catalog, dumps)
      yield* loadCast(db, catalog, dumps)
      yield* loadAkas(db, catalog, dumps)
      yield* loadReview(db, catalog, dumps)
    }),
}

// `21_series_de_filmes`: drops the series edges that point at lists, not at
// film series, when the catalog says which items are film series.

export const filmSeries: Step = {
  name: '21_series_de_filmes',
  load: (db) =>
    Effect.gen(function* () {
      if (
        (yield* db.get('SELECT 1 FROM series_de_filmes LIMIT 1')) === undefined
      )
        return
      yield* db.run(`
        DELETE FROM arestas
        WHERE predicado = 'serie' AND entidade_id NOT IN (SELECT item FROM series_de_filmes)
    `)
    }),
}

// `21_ano_da_estreia` (#1701): Wikidata's year over an IMDb year that is
// wrong. When `title.basics` puts a film more than one year after its
// earliest release (`estreias`, P577), `filmes.ano` takes the release's
// year, for the whole app: the posters, the filters, the Época do grupo,
// the year Restriction. One year apart is a festival against the release
// and stays; an IMDb year before the release stays too.

export const releaseYear: Step = {
  name: '21_ano_da_estreia',
  load: (db) =>
    Effect.asVoid(
      db.run(`
      UPDATE filmes
      SET ano = (SELECT CAST(substr(e.data, 1, 4) AS INTEGER) FROM estreias e WHERE e.filme_id = filmes.id)
      WHERE ano > (SELECT CAST(substr(e.data, 1, 4) AS INTEGER) FROM estreias e WHERE e.filme_id = filmes.id) + 1
    `),
    ),
}

// `24_main_country` (#1155): the País do filme, one country per film.
// Among the film's `pais` edges (P495), it is the one where an original
// language of the film (`idiomas_originais`) is official, by
// `config/official_languages.toml`; when two or more of its countries
// qualify, or none, the first listed (the order the edges were loaded in).
// The Wikidata dumps carry no country for the production company (P272's
// P17), so that step of the rule is skipped.

/** `config/official_languages.toml`: a language's Wikidata item → the
 * items of the countries where it is official. */
const OfficialLanguagesToml = Schema.Record(
  Schema.String,
  Schema.Array(Schema.String),
)

const MAIN_COUNTRIES_SQL = `
  WITH official AS (
    SELECT language.key AS language_id, country.value AS country_id
    FROM json_each(?1) language, json_each(language.value) country
  ),
  listed AS (
    SELECT filme_id, entidade_id, min(rowid) AS place
    FROM arestas WHERE predicado = 'pais'
    GROUP BY filme_id, entidade_id
  ),
  spoken AS (
    SELECT DISTINCT l.filme_id, l.entidade_id
    FROM listed l
    JOIN idiomas_originais i ON i.filme_id = l.filme_id
    JOIN official o ON o.language_id = i.idioma_id AND o.country_id = l.entidade_id
  ),
  only_one AS (
    SELECT filme_id, min(entidade_id) AS country_id
    FROM spoken GROUP BY filme_id HAVING count(*) = 1
  ),
  first_listed AS (
    SELECT filme_id, entidade_id, min(place) FROM listed GROUP BY filme_id
  )
  INSERT INTO main_countries (film_id, country_id)
  SELECT f.filme_id, coalesce(o.country_id, f.entidade_id)
  FROM first_listed f LEFT JOIN only_one o ON o.filme_id = f.filme_id`

export const mainCountry: Step = {
  name: '24_main_country',
  load: (db) =>
    Effect.gen(function* () {
      const official = yield* (yield* Environment).readConfig(
        'official_languages',
        OfficialLanguagesToml,
      )
      yield* db.run(MAIN_COUNTRIES_SQL, JSON.stringify(official))
    }),
}

// `12_subgeneros`: the Wikidata genre hierarchy (P279), so a Veto on a
// genre reaches its subgenres. Only for a catalog of dumps.

export const subgenres: Step = {
  name: '12_subgeneros',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      yield* loadSubgenres(
        db,
        yield* (yield* Environment).path('catalog'),
        dumps,
      )
    }),
}

// `60_faixas_etarias`: each age rating of the catalog converted to the scale
// L, 6, 10, 12, 14, 16, 18 (`catalog/age-rating.ts`); a label the table
// does not take leaves no row. ClassInd's own scale (Wikidata's, or TMDB's
// BR certification, #568) is not a conversion.

export const ageRatings: Step = {
  name: '60_faixas_etarias',
  load: (db) =>
    Effect.gen(function* () {
      const rows = yield* db.all(
        'SELECT fato_id, filme_id, propriedade, rotulo, fonte, data FROM classificacoes ORDER BY fato_id',
      )
      for (const row of rows) {
        const property = text(row, 'propriedade')
        const label = text(row, 'rotulo')
        const converted = convertRating(property, label)
        if (converted === undefined) continue
        const [system, rating] = converted
        yield* db.run(
          `INSERT INTO faixas_etarias (fato_id, filme_id, faixa, idade, sistema, propriedade, rotulo,
                                           convertida, fonte, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          text(row, 'fato_id'),
          text(row, 'filme_id'),
          rating,
          ratingAge(rating),
          system,
          property,
          label,
          CLASSIND_PROPERTIES.has(property) ? 0 : 1,
          text(row, 'fonte'),
          text(row, 'data'),
        )
      }
    }),
}
