import { createHash, randomBytes } from 'node:crypto'
import {
  readdirSync,
  readFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import {
  join,
  relative,
  basename,
  dirname,
  resolve,
  isAbsolute,
} from 'node:path'
import { Effect, Schema } from 'effect'
import {
  type Connection,
  type SqliteError,
  Sqlite,
  withRebuildFile,
} from '../sqlite/Sqlite.ts'
import { SCHEMA_VERSION } from './schema-version.ts'
import { loadTitleNames } from './title-names.ts'
import {
  loadAkas,
  loadCast,
  loadTmdbNumbers,
  loadGraph,
  loadImdb,
  loadSubgenres,
  insertAgeRating,
  IMDB_BR_TITLE,
  IMDB_ORIGINAL_TITLE,
} from '../catalog/credits.ts'
import { loadReview, loadModelTags } from '../catalog/availability.ts'
import {
  missingGroups,
  readVersions,
  type Dumps,
  EMBEDDINGS,
  TMDB_TITLES,
  TMDB_EXTRAS,
} from '../catalog/dumps.ts'
import {
  type EngineError,
  Environment,
  engineError,
  OWN_TAG_POSITIONS,
} from '../runtime/EngineError.ts'
import { timedPart } from '../runtime/Engine.ts'
import { text, num, LINK_PREDICATE } from '../sqlite/row.ts'
import { compareTuple, factId, pyReprStr } from '../compat/text.ts'
import { CsvReader, loadImdbRatings } from '../imports/ratings.ts'
import { loadPerson } from '../people/facts.ts'
import { readPeople, loadFavorites } from '../people/people.ts'
import { loadFollows } from '../social/profile.ts'
import { loadSessions } from '../sessions/facts.ts'
import { loadEpisodes } from '../episodes/facts.ts'
import { loadFilmLists } from '../social/lists.ts'
import { loadHeartsComments } from '../social/comments.ts'
import { loadLetterboxd } from '../imports/letterboxd.ts'
import { loadSimkl } from '../imports/backups.ts'
import { loadTrakt } from '../imports/trakt.ts'
import { loadEmbeddings } from '../catalog/embeddings.ts'
import {
  loadTmdbTitles,
  TMDB_PT_BR_TITLE,
  loadTmdbExtras,
  TMDB_ALT_BR_TITLE,
} from '../catalog/film-details.ts'
import { ENTITY_LINKS } from '../catalog/search.ts'
import { DataStore } from '../data/DataStore.ts'
import { keepAddedFilms } from '../catalog/additions.ts'
import { indexEntryNames } from '../catalog/tmdb-choices.ts'
import type { Run } from '../runtime/Run.ts'
import type { Tmdb } from '../sources/Tmdb.ts'

// Apply the catalog and activity scripts in name order.
//
// A rebuild stamps the schema's version (`SCHEMA_VERSION`) in the file's `user_version`, and `Sqlite` refuses to
// open a file with another one (#258): the deploy swaps the code and `db:publish` the database, so code can reach a
// database built by another schema, where the first query that touches a new column fails as `internal`. The
// version is a constant, since the app's bundle has no `.sql` files to hash; a test holds it to `schemaHash()`.

const SCHEMA = join(import.meta.dirname, 'schema')
const COMPACT = join(SCHEMA, 'compact')

/** A folder's `.sql` files, in the order a rebuild applies them. */
const sqlFiles = (folder: string): readonly string[] =>
  readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()

/** The hash `SCHEMA_VERSION` must equal: the first 28 bits of a SHA-256 of
 * every file's name (relative to `schema/`) and text, in order, so it fits
 * SQLite's 32-bit `user_version` and is never 0, the version of a file
 * nothing stamped. */
export const schemaHash = (schema = SCHEMA): number => {
  const hash = createHash('sha256')
  for (const folder of [schema, join(schema, 'compact')])
    for (const name of sqlFiles(folder)) {
      const file = join(folder, name)
      // With `/` on Windows too: the number is the same on every system.
      hash.update(`${relative(schema, file).replaceAll('\\', '/')}\0`)
      hash.update(readFileSync(file))
      hash.update('\0')
    }
  return Number.parseInt(hash.digest('hex').slice(0, 7), 16) || 1
}

/** Creates every table, index and view on an empty database, and stamps
 * the schema's version. */
const applySchema = (db: Connection): Effect.Effect<void, SqliteError> =>
  Effect.forEach(
    sqlFiles(SCHEMA),
    (file) => db.exec(readFileSync(join(SCHEMA, file), 'utf8')),
    { discard: true },
  ).pipe(
    Effect.andThen(() => db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)),
  )

/** Moves what the loading steps wrote into the compact tables and views of
 * `schema/compact/` (#891), inside the load's transaction. */
const applyCompaction = (db: Connection): Effect.Effect<void, SqliteError> =>
  Effect.forEach(
    sqlFiles(COMPACT),
    (file) => db.exec(readFileSync(join(COMPACT, file), 'utf8')),
    { discard: true },
  )

// `11_catalogo_real`: the catalog dumps pinned in the versions manifest (IMDb, Wikidata, GroupLens), read when the
// catalog folder has no `filmes.csv` (a folder of ready tables, the fixture's, goes through `20_tabelas_csv`
// instead).

/** The checked manifest of each rebuild, so `12_subgeneros` does not hash
 * the gigabytes of dumps a second time (Python read it twice). */
const checked = new WeakMap<Connection, Dumps>()

/** The Wikidata dumps this code loads and the manifest lacks (`wikidata-tmdb`);
 * none for a catalog of ready tables. The rebuild goes on without them, so
 * who publishes its database asks first. */
export const missingDumps: Effect.Effect<
  ReadonlyArray<string>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const environment = yield* Environment
  const catalog = yield* environment.path('catalog')
  return existsSync(join(catalog, 'filmes.csv'))
    ? []
    : missingGroups(yield* environment.path('versions'))
})

/** The pinned dumps, or `undefined` for a catalog of ready tables. */
const pinnedDumps = (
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

const realCatalog: Step = {
  name: '11_catalogo_real',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* timedPart(
        '11_catalogo_real:manifest',
        pinnedDumps(db),
      )
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      // Create the compact genome while the staging table is still empty.
      yield* timedPart('compact', applyCompaction(db))
      const indexes = yield* deferIndexes(db)
      const kept = new Set(
        (yield* (yield* DataStore).catalogAdditions).map(
          (addition) => addition.tconst,
        ),
      )
      yield* timedPart(
        '11_catalogo_real:imdb',
        loadImdb(db, catalog, dumps, kept),
      )
      yield* timedPart('11_catalogo_real:graph', loadGraph(db, catalog, dumps))
      yield* timedPart('11_catalogo_real:cast', loadCast(db, catalog, dumps))
      yield* timedPart(
        '11_catalogo_real:tmdb',
        loadTmdbNumbers(db, catalog, dumps),
      )
      yield* timedPart('11_catalogo_real:akas', loadAkas(db, catalog, dumps))
      yield* timedPart(
        '11_catalogo_real:review',
        loadReview(db, catalog, dumps),
      )
      yield* timedPart('indexes', db.exec(indexes))
    }),
}

const addedFilms: Step = {
  name: '21_filmes_acrescentados',
  load: keepAddedFilms,
}

// `21_series_de_filmes`: drops the series edges that point at lists, not at film series, when the catalog says
// which items are film series.

const filmSeries: Step = {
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

// `21_ano_da_estreia` (#1701): Wikidata's year over an IMDb year that is wrong. When `title.basics` puts a film
// more than one year after its earliest release (`estreias`, P577), `filmes.ano` takes the release's year, for the
// whole app: the posters, the filters, the Época do grupo, the year Restriction. One year apart is a festival
// against the release and stays; an IMDb year before the release stays too.

const releaseYear: Step = {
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

// `24_main_country` (#1155): the País do filme, one country per film. Among the film's `pais` edges (P495), it is
// the one where an original language of the film (`idiomas_originais`) is official, by
// `config/official_languages.toml`; when two or more of its countries qualify, or none, the first listed (the order
// the edges were loaded in). The Wikidata dumps carry no country for the production company (P272's P17), so that
// step of the rule is skipped.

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

const mainCountry: Step = {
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

// `25_nomes` (#4187): the other names of each title. It asks the País do filme, so it comes after `24_main_country`.

const titleNames: Step = { name: '25_nomes', load: loadTitleNames }

// `12_subgeneros`: the Wikidata genre hierarchy (P279), so a Veto on a genre reaches its subgenres. Only for a
// catalog of dumps.

const subgenres: Step = {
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

// `60_faixas_etarias`: each age rating of the catalog converted to the scale L, 6, 10, 12, 14, 16, 18
// (`catalog/age-rating.ts`); a label the table does not take leaves no row. ClassInd's own scale (Wikidata's, or
// TMDB's BR certification, #568) is not a conversion.

const ageRatings: Step = {
  name: '60_faixas_etarias',
  load: (db) =>
    Effect.gen(function* () {
      const rows = yield* db.all(
        'SELECT fato_id, filme_id, propriedade, rotulo, fonte, data FROM classificacoes ORDER BY fato_id',
      )
      for (const row of rows)
        yield* insertAgeRating(db, {
          factId: text(row, 'fato_id'),
          film: text(row, 'filme_id'),
          property: text(row, 'propriedade'),
          label: text(row, 'rotulo'),
          source: text(row, 'fonte'),
          day: text(row, 'data'),
        })
    }),
}

// `20_tabelas_csv` (`catalogo/tabelas.py`): `<catalog>/<table>.csv` goes straight into `<table>`. The header names
// the columns; when the table has `fato_id` and the CSV does not, the id comes from the row's content. An empty
// cell is NULL. A CSV with no table of its name is an error, so the fixture has no forgotten file.

/** Python's `sorted` of str: code point order. */
const byCodePoint = (a: string, b: string) => compareTuple([a], [b])

const loadCsv = (db: Connection, table: string, folder: string) =>
  Effect.gen(function* () {
    const file = `${table}.csv`
    const tableColumns = (yield* db.all(`PRAGMA table_info("${table}")`)).map(
      (row) => String(row['name']),
    )
    const reader = new CsvReader(
      readFileSync(join(folder, file), 'utf8'),
      false,
    )
    const header = reader.next()
    if (header === null || header.length === 0) return
    const unknown = [...new Set(header)]
      .filter((name) => !tableColumns.includes(name))
      .sort(byCodePoint)
    if (unknown.length > 0)
      return yield* engineError(
        'invalid_catalog',
        `${file}: colunas fora do esquema: [${unknown.map(pyReprStr).join(', ')}]`,
      )
    const makeId =
      tableColumns.includes('fato_id') && !header.includes('fato_id')
    const columns = makeId ? [...header, 'fato_id'] : header
    const sql = `INSERT INTO "${table}" (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
    for (let line = 2; ; line++) {
      const row = reader.next()
      if (row === null) return
      const values: (string | null)[] = row.map((v) => (v === '' ? null : v))
      if (makeId) values.push(factId(table, ...row))
      if (values.length !== columns.length)
        // Where sqlite3 refuses the bindings; node:sqlite would bind NULLs.
        return yield* engineError(
          'invalid_catalog',
          `${file}, linha ${line}: Incorrect number of bindings supplied. The current statement uses ${columns.length}, and there are ${values.length} supplied.`,
        )
      yield* db
        .run(sql, ...values)
        .pipe(
          Effect.catchTag('SqliteError', (error) =>
            Effect.fail(
              engineError(
                'invalid_catalog',
                `${file}, linha ${line}: ${error.message}`,
              ),
            ),
          ),
        )
    }
  })

const csvTables: Step = {
  name: '20_tabelas_csv',
  load: (db) =>
    Effect.gen(function* () {
      // `11_catalogo_real` already refused a folder without filmes.csv, so
      // Python's "pasta do catálogo não encontrada" cannot happen here.
      const folder = yield* (yield* Environment).path('catalog')
      // In the order the schema created them, so foreign keys hold.
      const tables = (yield* db.all(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY rowid",
      )).map((row) => String(row['name']))
      for (const file of readdirSync(folder)
        .filter((name) => name.endsWith('.csv'))
        .sort(byCodePoint)) {
        const stem = file.slice(0, -'.csv'.length)
        if (!tables.includes(stem))
          return yield* engineError(
            'invalid_catalog',
            `${file}: não há tabela '${stem}' no esquema`,
          )
      }
      for (const table of tables)
        if (existsSync(join(folder, `${table}.csv`)))
          yield* loadCsv(db, table, folder)
    }),
}

// `10_pessoas`: every Pessoa file of filmes-dados.

const people: Step = {
  name: '10_pessoas',
  load: (db) =>
    Effect.flatMap(readPeople, (all) =>
      Effect.forEach(all, (person) => loadPerson(db, person), {
        discard: true,
      }),
    ),
}

// Seguir (#597): every `follows/<slug>.md` of filmes-dados into `follows`.

const follows: Step = {
  name: '11_follows',
  load: loadFollows,
}

// `40_sessoes`: every Session file, with its Feedback Fatos.

const sessions: Step = {
  name: '40_sessoes',
  load: (db) => Effect.asVoid(loadSessions(db)),
}

// `episodios_vistos`: every Pessoa's episode history (#513), after the imports and the Sessions, whose Notas of a
// show a derived Nota yields to.

const episodes: Step = {
  name: 'episodios_vistos',
  load: loadEpisodes,
}

// `72_favorites`: every Pessoa's Favoritos (#660), for "Nos Favoritos de" on the film page (#1174).

const favorites: Step = {
  name: '72_favorites',
  load: loadFavorites,
}

// `70_film_lists`: every Lista (#595), for the Feed.

const filmLists: Step = {
  name: '70_film_lists',
  load: loadFilmLists,
}

// Curtidas e Comentários públicos (#601): every `hearts/<slug>.md` into `hearts` and every comment under
// `comments/` into `public_comments`.

const heartsComments: Step = {
  name: '71_hearts_comments',
  load: loadHeartsComments,
}

// `31_letterboxd`, `32_trakt`, `33_imdb` and `34_simkl`: the Pessoas' stored imports, through the same loaders the
// import commands use.

const letterboxd: Step = {
  name: '31_letterboxd',
  load: (db) => loadLetterboxd(db),
}

const trakt: Step = { name: '32_trakt', load: loadTrakt }

const imdb: Step = { name: '33_imdb', load: loadImdbRatings }

const simkl: Step = { name: '34_simkl', load: loadSimkl }

// `11_tags_do_modelo` (#390): the model tags dump pinned in the manifest, after the real catalog has loaded the
// genome, so a film with a genome row gets none. A catalog of ready tables (the fixture's) brings
// `tags_do_modelo.csv` through `20_tabelas_csv` instead.

const modelTags: Step = {
  name: '11_tags_do_modelo',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadModelTags(db, catalog, dumps)
    }),
}

// `21_vetores_do_enredo` (#1412): the plot embeddings `pnpm embeddings merge` pinned go into `vetores_do_enredo`,
// for the films of the Catálogo. A catalog of ready tables (the fixture's) has no dumps and skips it.

const embeddings: Step = {
  name: '21_vetores_do_enredo',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadEmbeddings(db, catalog, dumps.get(EMBEDDINGS))
    }),
}

// `70_parecenca`: the similarity precompute (schema in `51_parecenca.sql`): each tag's mean over the genome, each
// MovieLens tag's rarity, the norm of each film's MovieLens tag vector, each film's own tags for the Clima (#439),
// and each TMDB keyword's search key and rarity with the norm of each film's keyword vector (#1404), and the films
// on either side of a MovieLens neighbour row (#1406). `ln` is the connection's function (`sqlite/functions.ts`),
// as Python registered `math.log`.

export const similarity = {
  name: '70_parecenca',
  load: (db: Connection) =>
    Effect.gen(function* () {
      yield* db.run(`
        INSERT INTO tags_no_catalogo (fonte, tag, valor)
        SELECT 'genoma', tag, sum(relevancia) * 1.0 / (SELECT count(DISTINCT filme_id) FROM genoma)
        FROM genoma GROUP BY tag`)
      yield* db.run(`
        INSERT INTO tags_no_catalogo (fonte, tag, valor)
        SELECT 'tags_movielens', tag, ln((SELECT count(DISTINCT filme_id) FROM tags_movielens) * 1.0 / count(*))
        FROM tags_movielens GROUP BY tag`)
      yield* db.run(`
        INSERT INTO posicoes_das_tags (fonte, filme_id, tag, posicao)
        SELECT 'genoma', filme_id, tag, posicao FROM (
          SELECT g.filme_id, g.tag, RANK() OVER (PARTITION BY g.filme_id ORDER BY g.relevancia - m.valor DESC) AS posicao
          FROM genoma g JOIN tags_no_catalogo m ON m.fonte = 'genoma' AND m.tag = g.tag)
        WHERE posicao <= ${OWN_TAG_POSITIONS}`)
      yield* db.run(`
        INSERT INTO posicoes_das_tags (fonte, filme_id, tag, posicao)
        SELECT 'tags_movielens', filme_id, tag, posicao FROM (
          SELECT filme_id, tag, RANK() OVER (PARTITION BY filme_id ORDER BY usuarios DESC) AS posicao
          FROM tags_movielens)
        WHERE posicao <= ${OWN_TAG_POSITIONS}`)
      const norms = new Map<string, number>()
      for (const row of yield* db.all(`
            SELECT t.filme_id, t.usuarios, r.valor FROM tags_movielens t
            JOIN tags_no_catalogo r ON r.fonte = 'tags_movielens' AND r.tag = t.tag
            ORDER BY t.filme_id, t.tag`)) {
        const film = text(row, 'filme_id')
        const term = Math.log1p(num(row, 'usuarios')) * num(row, 'valor')
        norms.set(film, (norms.get(film) ?? 0) + term * term)
      }
      for (const [film, square] of norms)
        yield* db.run(
          'INSERT INTO normas_tags_movielens (filme_id, norma) VALUES (?, ?)',
          film,
          Math.sqrt(square),
        )
      yield* db.run(`
        INSERT INTO filmes_na_vizinhanca (filme_id)
        SELECT filme_id FROM vizinhos UNION SELECT vizinho_id FROM vizinhos`)
      yield* db.run(`
        INSERT INTO palavras_tmdb_no_catalogo (palavra, chave, raridade)
        SELECT palavra, search_key(palavra), ln((SELECT count(DISTINCT filme_id) FROM palavras_chave_tmdb) * 1.0 / count(*))
        FROM palavras_chave_tmdb GROUP BY palavra`)
      yield* db.run(`
        INSERT INTO normas_palavras_tmdb (filme_id, norma)
        SELECT k.filme_id, sqrt(sum(r.raridade * r.raridade)) FROM palavras_chave_tmdb k
        JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
        GROUP BY k.filme_id`)
    }),
} satisfies Step

// `71_escalas_de_gosto`: the percentile of each rating of each MovieLens user of the taste neighbours' sample on
// that user's own scale (schema in `52_vizinhos_de_gosto.sql`), the same mid-rank as a Pessoa's `ratingPercentile`:
// the share of the user's ratings below it plus half of the equal ones.

const TASTE_SCALES_SQL = `
  INSERT INTO percentis_gosto_movielens (usuario, nota, percentil)
  SELECT usuario, nota,
         (coalesce(sum(quantidade) OVER abaixo, 0) + quantidade / 2.0)
           / sum(quantidade) OVER todas
  FROM (SELECT usuario, nota, count(*) AS quantidade
        FROM notas_gosto_movielens GROUP BY usuario, nota)
  WINDOW todas AS (PARTITION BY usuario),
         abaixo AS (PARTITION BY usuario ORDER BY nota
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)`

const tasteScales: Step = {
  name: '71_escalas_de_gosto',
  load: (db) => Effect.asVoid(db.run(TASTE_SCALES_SQL)),
}

// `22_titulos` (#466): every known title of a film in `titulos`, and the Brazilian one in `filmes.titulo_br`. It
// runs after the catalog (real or the fixture's CSVs), so a source a catalog step already put in `titulos` (a
// fixture row, IMDb's akas of `catalog/akas.ts`) counts too. A new source of Brazilian titles is a place in
// `BR_TITLE_SOURCES`.

// `21_titulos_tmdb` (#468): the TMDB pt-BR titles `update` prefetched for the Candidatos go into `titulos` before
// `22_titulos` picks the Brazilian title, where their Fonte comes first. A catalog of ready tables (the fixture's)
// has no dumps and skips it.

const tmdbTitles: Step = {
  name: '21_titulos_tmdb',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadTmdbTitles(db, catalog, dumps.get(TMDB_TITLES))
    }),
}

// `21_extras_tmdb` (#568): the TMDB extras `update` prefetched for the Candidatos go into `tmdb_extras`, their BR
// certification into `classificacoes` (before `60_faixas_etarias` converts it) and their BR alternative titles into
// `titulos` (before `22_titulos` picks the Brazilian title), and their keywords, recommendations and collection
// (#1403) into tables of their own. A catalog of ready tables (the fixture's) has no dumps and skips it.

const tmdbExtras: Step = {
  name: '21_extras_tmdb',
  load: (db) =>
    Effect.gen(function* () {
      const dumps = yield* pinnedDumps(db)
      if (dumps === undefined) return
      const catalog = yield* (yield* Environment).path('catalog')
      yield* loadTmdbExtras(db, catalog, dumps.get(TMDB_EXTRAS))
    }),
}

// `22_chaves_de_titulo`: each film's title folded as the search folds it (`search_key`), so the Galeria sorts by
// title through an index (#554). A column, not an index on the expression: a plain SQLite client can still write
// `filmes` without the engine's functions.

const titleKeys: Step = {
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

const titles: Step = {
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
      yield* db.run(
        `UPDATE titulos_de_paises SET chave = (
           SELECT k FROM (SELECT search_key(titulos_de_paises.titulo) AS k)
           WHERE k <> '' AND NOT EXISTS (
             SELECT 1 FROM titulos t
             WHERE t.filme_id = titulos_de_paises.filme_id AND t.chave = k))`,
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

// `23_busca` (#469): the Catálogo search's tables. Each distinct key of a film's titles in `titulos` (with its
// votes and year, for the order) and each entity label's key, by search kind with how many films it links, each
// under a trigram index. It runs after `22_titulos`, so every title source a step put there is searched. The titles
// of other countries (`titulos_de_paises`, #3816) have an index of their own, which the search reads after this one.

const searchIndex: Step = {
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
      for (const fts of [
        'titulos_busca_fts',
        'titulos_de_paises_fts',
        'rotulos_busca_fts',
      ])
        yield* db.run(`INSERT INTO ${fts} (${fts}) VALUES ('rebuild')`)
      yield* indexEntryNames(db)
    }),
}

// The loading steps, in Python's module order (`banco/etapas/*.py` sorted by name): later steps read what earlier
// ones loaded (the age ratings read the catalog's, the similarity reads the tags). A new step goes in its name's
// place.

const STEPS: ReadonlyArray<Step> = [
  people,
  follows,
  realCatalog,
  modelTags,
  subgenres,
  csvTables,
  addedFilms,
  filmSeries,
  releaseYear,
  tmdbTitles,
  tmdbExtras,
  embeddings,
  titleKeys,
  titles,
  searchIndex,
  mainCountry,
  titleNames,
  letterboxd,
  trakt,
  imdb,
  simkl,
  sessions,
  episodes,
  ageRatings,
  similarity,
  tasteScales,
  filmLists,
  heartsComments,
  favorites,
]

// `reconstruir` (`banco/reconstrucao.py`): builds the database from nothing, the schema first, then the loading
// steps in order, into a temporary file next to `FILMES_BANCO`, and swaps it in at the end, so there is never a
// half-built database. The write lock is held throughout: a write that landed during the build would be lost by the
// swap.
//
// CSV catalogs still load the original genome table and compact it after the steps (#891).
//
// The file comes out in WAL mode (#125), so a long read (`evaluate`) never blocks a write. The mode is switched
// after the build, not before: in WAL the one big transaction would first go whole into the `-wal`. Closing the
// file checkpoints it, so the swap moves one file, and the `-wal`/`-shm` the old database left beside the target go
// first: SQLite would read them as the new file's.

/** The code repository, which a database built from the real catalog must
 * stay out of (Python's `RAIZ`). */
export const REPOSITORY = resolve(import.meta.dirname, '../../../..')

export interface Rebuilt {
  /** The database's path, as configured. */
  readonly database: string
  /** Rows per table, by table name. */
  readonly tables: Readonly<Record<string, number>>
}

export const isInside = (path: string, folder: string): boolean => {
  const rest = relative(folder, path)
  return rest === '' || (!rest.startsWith('..') && !isAbsolute(rest))
}

/** Rows per table, in name order (`sqlite_*` left out). */
const countTables = (db: Connection) =>
  Effect.gen(function* () {
    const tables: Record<string, number> = {}
    const names = yield* db.all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    for (const { name } of names) {
      const row = yield* db.get(`SELECT count(*) AS n FROM "${String(name)}"`)
      tables[String(name)] = Number(row?.['n'])
    }
    return tables
  })

// Keep the published schema (and its hash) identical. Save the actual DDL
// before dropping secondary indexes whose first readers run after the dumps.
const deferIndexes = (db: Connection) =>
  Effect.gen(function* () {
    const indexes = yield* db.all(`
      SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name IN (
        'genoma_relevancias_por_tag', 'episodios_por_serie', 'notas_gosto_por_filme',
        'tags_movielens_por_tag', 'arestas_por_entidade', 'arestas_por_filme',
        'metadados_wikidata_por_valor'
      )`)
    for (const index of indexes)
      yield* db.exec(`DROP INDEX "${String(index['name'])}"`)
    return indexes.map((index) => String(index['sql'])).join(';')
  })

const build = (db: Connection) =>
  Effect.gen(function* () {
    // Only this disposable file skips journaling and sync. Its connection
    // closes before the atomic rename, and readers open fresh connections.
    yield* db.exec(`
      PRAGMA synchronous = OFF;
      PRAGMA cache_size = -524288;
      PRAGMA temp_store = MEMORY;`)
    yield* timedPart('schema', applySchema(db))
    yield* db.exec('BEGIN')
    for (const step of STEPS) yield* timedPart(step.name, step.load(db))
    if (!checked.has(db)) yield* timedPart('compact', applyCompaction(db))
    yield* timedPart('commit', db.exec('COMMIT'))
    if (!checked.has(db)) yield* timedPart('vacuum', db.exec('VACUUM'))
    const tables = yield* timedPart('count', countTables(db))
    yield* timedPart('wal', db.exec('PRAGMA journal_mode = WAL'))
    return tables
  })

/** The old database's companions beside the target: the new file must not
 * open with them. */
const removeCompanions = (target: string) =>
  Effect.sync(() => {
    for (const companion of ['-wal', '-shm', '-journal'])
      rmSync(`${target}${companion}`, { force: true })
  })

export const rebuild: Effect.Effect<
  Rebuilt,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore | Tmdb | Run
> = Effect.gen(function* () {
  const environment = yield* Environment
  const target = yield* environment.path('database')
  const catalog = yield* environment.path('catalog')
  if (
    !existsSync(join(catalog, 'filmes.csv')) &&
    isInside(resolve(target), REPOSITORY)
  )
    return yield* engineError(
      'invalid_config',
      'ponha FILMES_BANCO fora do repositório de código',
    )
  mkdirSync(dirname(resolve(target)), { recursive: true })
  const temporary = join(
    dirname(resolve(target)),
    `${basename(target)}.${randomBytes(6).toString('hex')}.novo`,
  )
  return yield* (yield* Sqlite).replace(
    Effect.acquireUseRelease(
      Effect.succeed(temporary),
      (file) =>
        Effect.gen(function* () {
          const tables = yield* withRebuildFile(file, build)
          yield* removeCompanions(target)
          yield* Effect.sync(() => renameSync(file, target))
          return { database: target, tables }
        }),
      (file) => Effect.sync(() => rmSync(file, { force: true })),
    ),
  )
})

// One loading step of a rebuild (Python's `banco/etapas/NN_area.py`): it fills the new database, after the schema,
// inside the rebuild's single transaction.

interface Step {
  /** Python's module name (`20_tabelas_csv`), which fixes the order. */
  readonly name: string
  readonly load: (
    db: Connection,
  ) => Effect.Effect<
    void,
    EngineError | SqliteError,
    Environment | DataStore | Tmdb | Run
  >
}
