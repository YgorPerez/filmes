// The IMDb import (#285): a Pessoa's "Your Ratings" CSV, or her Watchlist
// CSV (#643), told apart by the header. `Const`
// is the tconst, so a film resolves only by being in the Catálogo; the rest
// (series, episodes, films the Catálogo lacks) is reported, not queued, and
// comes in at the next rebuild if the Catálogo gains it.
//
// Each row is a Nota (and so a Já visto, by the `ja_vistos` view), IMDb's
// 1 to 10 halved to the 0.5 to 5 of the others, read on the Pessoa's Escala
// like any Nota. Fatos have an `imdb:...` fato_id and Fonte "IMDb de
// <name>". A Watchlist row is a [watchlist] Fato, and each Watchlist CSV
// holds the whole list of its day, so the latest one replaces the earlier
// ones (`withLatestWatchlist`), like Letterboxd's. Every change reloads the Pessoa's IMDb Fatos from all her stored
// CSVs, so the database can always be rebuilt from filmes-dados.
import { attempt } from './attempt.ts'
import { basename } from 'node:path'
import { Effect } from 'effect'
import { factId, pyFloat } from '../compat/fact-id.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { readImdbRatings } from './imdb-ratings.ts'
import { isImdbWatchlist, readImdbWatchlist } from './imdb-watchlist.ts'
import { withLatestWatchlist, type ExportRows } from './watchlist.ts'
import { storedImports, storeImport } from './stored.ts'
import { requireImportTables } from './trakt.ts'
import { inCatalog, leftOutFilm, type LeftOutFilm } from './film-ids.ts'
import { tasteChange, tasteSnapshot, type TasteChange } from './taste-change.ts'

/** The kind of a Pessoa's `imports:` records this module reads. */
const IMDB_KIND = 'imdb'

/** The tables the IMDb Fatos go to. */
const FACT_TABLES = ['notas', 'watchlist'] as const

/** A row of either CSV: a Nota has its rating, a Watchlist entry none. */
interface ImdbRow {
  readonly film: string
  readonly date: string
  readonly title: string | null
  readonly rating: number | null
}

/** The rows of one CSV, a Watchlist's or the ratings'. */
const readImdbFile = (
  name: string,
  content: Uint8Array,
): ExportRows<ImdbRow> =>
  isImdbWatchlist(content)
    ? {
        rows: readImdbWatchlist(name, content).map((row) => ({
          ...row,
          rating: null,
        })),
        hasWatchlist: true,
      }
    : { rows: readImdbRatings(name, content), hasWatchlist: false }

const isWatchlist = (row: ImdbRow) => row.rating === null

/** The rows of every CSV the Pessoa has stored, in record order, with the
 * Watchlist of the latest Watchlist CSV only. */
const personImdbFiles = (
  person: Person,
): Effect.Effect<ExportRows<ImdbRow>[], EngineError, Environment | DataStore> =>
  storedImports(person, IMDB_KIND, (path, content) =>
    attempt(() => readImdbFile(basename(path), content)),
  )

const personImdbRows = (
  person: Person,
): Effect.Effect<ImdbRow[], EngineError, Environment | DataStore> =>
  Effect.map(personImdbFiles(person), (files) =>
    withLatestWatchlist(files, isWatchlist),
  )

/** Writes one row's Fato: a Nota, or a [watchlist] entry. */
const insertRow = (
  db: Connection,
  person: Person,
  row: ImdbRow,
  source: string,
): Effect.Effect<void, SqliteError> =>
  row.rating === null
    ? db.run(
        `INSERT INTO watchlist (fato_id, pessoa, filme_id, fonte, data)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(IMDB_KIND, 'watchlist', person.slug, row.film, row.date),
        person.slug,
        row.film,
        source,
        row.date,
      )
    : db.run(
        `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(
          IMDB_KIND,
          'notas',
          person.slug,
          row.film,
          row.date,
          pyFloat(row.rating),
        ),
        person.slug,
        row.film,
        source,
        row.date,
        row.rating,
      )

/** A rated title the Catálogo does not have. */
export interface ImdbOutside {
  readonly film: string
  readonly title: string | null
}

/** Replaces the Pessoa's IMDb Fatos by those of the rows; the titles left
 * out, each once, in the order the rows had them. */
const loadPerson = (
  db: Connection,
  person: Person,
  rows: readonly ImdbRow[],
): Effect.Effect<ImdbOutside[], SqliteError> =>
  Effect.gen(function* () {
    for (const table of FACT_TABLES)
      yield* db.run(
        `DELETE FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'imdb:%'`,
        person.slug,
      )
    const source = `IMDb de ${person.name}`
    const known = new Map<string, boolean>()
    const outside = new Map<string, ImdbOutside>()
    for (const row of rows) {
      let inCatalog = known.get(row.film)
      if (inCatalog === undefined) {
        inCatalog =
          (yield* db.get('SELECT 1 FROM filmes WHERE id = ?', row.film)) !==
          undefined
        known.set(row.film, inCatalog)
      }
      if (!inCatalog) {
        if (!outside.has(row.film))
          outside.set(row.film, { film: row.film, title: row.title })
        continue
      }
      yield* insertRow(db, person, row, source)
    }
    return [...outside.values()]
  })

/** Redoes every Pessoa's IMDb Fatos: the rebuild. */
export const loadImdb = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    for (const person of yield* readPeople) {
      const rows = yield* personImdbRows(person)
      if (rows.length > 0) yield* loadPerson(db, person, rows)
    }
  })

/** Every IMDb Fato wiped and loaded again, in its own write: what the app
 * runs on start (#104), like `reloadTrakt`. */
export const reloadImdb: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write((db) =>
    Effect.gen(function* () {
      for (const table of FACT_TABLES)
        yield* db.run(`DELETE FROM ${table} WHERE fato_id LIKE 'imdb:%'`)
      yield* loadImdb(db)
    }),
  ),
)

/** Redoes the Pessoa's IMDb Fatos from the CSVs she has now, even none. */
export const reloadPersonImdb = (
  db: Connection,
  person: Person,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.flatMap(personImdbRows(person), (rows) =>
    Effect.asVoid(loadPerson(db, person, rows)),
  )

/** The titles of all her CSVs the Catálogo does not have, each once
 * (#348): what the notice of each import said was left out. */
export const imdbLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const outside = new Map<string, LeftOutFilm>()
    for (const row of yield* personImdbRows(person))
      if (!outside.has(row.film) && !(yield* inCatalog(db, row.film)))
        outside.set(row.film, leftOutFilm({ name: row.title, imdb: row.film }))
    return [...outside.values()]
  })

export type ImdbFactCounts = Readonly<Record<'ratings' | 'watchlist', number>>

const countIn = (
  db: Connection,
  table: (typeof FACT_TABLES)[number],
  slug: string,
): Effect.Effect<number, SqliteError> =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'imdb:%'`,
      slug,
    ),
    (row) => Number(row?.n ?? 0),
  )

export const imdbFactCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<ImdbFactCounts, SqliteError> =>
  Effect.all({
    ratings: countIn(db, 'notas', slug),
    watchlist: countIn(db, 'watchlist', slug),
  })

export interface ImdbImport {
  readonly person: string
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: ImdbFactCounts
  readonly newFacts: ImdbFactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  /** Titles the Catálogo does not have, from all her CSVs. */
  readonly outsideCatalog: readonly ImdbOutside[]
}

export interface ImdbImportInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The CSV's bytes. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Imports a Pessoa's IMDb ratings or Watchlist CSV: keeps it and reloads her IMDb
 * Fatos from all her CSVs. */
export const importImdb = (
  input: ImdbImportInput,
): Effect.Effect<
  ImdbImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | DataStore
> =>
  Effect.gen(function* () {
    const file = yield* attempt(() =>
      readImdbFile(input.original, input.content),
    )
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import imdb ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* requireImportTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* imdbFactCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          const stored = yield* personImdbFiles(person)
          const outsideCatalog = yield* loadPerson(
            db,
            person,
            withLatestWatchlist([...stored, file], isWatchlist),
          )
          const after = yield* imdbFactCounts(db, person.slug)
          const kept = yield* storeImport(
            person,
            IMDB_KIND,
            input.original,
            input.content,
            'csv',
          )
          return {
            person: person.slug,
            file: kept.file,
            newFile: kept.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, IMDB_KIND, taste),
            newFacts: {
              ratings: after.ratings - before.ratings,
              watchlist: after.watchlist - before.watchlist,
            },
            outsideCatalog,
          }
        }),
    )
  })
