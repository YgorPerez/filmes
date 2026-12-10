// The generic CSV import (#645): the Pessoa uploads a CSV and maps its
// columns (`csv-mapped-file.ts`). `dryRun` reads it and resolves its first
// rows offline, writing nothing, for the preview she checks before
// importing. The import keeps the document, asks TMDB for the titles the
// Catálogo and Wikidata did not resolve, and reloads the Fatos of
// Letterboxd's loader, which takes the CSVs' rows too, so the rebuild and
// the app's reload need no step of their own.
//
// Fatos have a `csv:...` fato_id and Fonte "CSV <file name> de <name>". The
// newest import of the same file name replaces the earlier ones.
import { basename } from 'node:path'
import { Effect } from 'effect'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { TMDB_ATTRIBUTION, type Tmdb } from '../sources/Tmdb.ts'
import { titleColumnsSql, titlesOfRow } from '../catalog/title.ts'
import { attempt } from './attempt.ts'
import { filmsByTitle, titledKey } from './catalog-title.ts'
import {
  CSV_KIND,
  csvText,
  decodeCsvDocument,
  encodeCsvDocument,
  letterboxdRowOf,
  newestByName,
  readCsvDocument,
  type CsvDocument,
  type CsvMappedRow,
  type CsvMapping,
} from './csv-mapped-file.ts'
import { inCatalog, leftOutFilm, type LeftOutFilm } from './film-ids.ts'
import {
  countFacts,
  ensureLetterboxdTables,
  letterboxdReport,
  loadLetterboxd,
  personLetterboxdRows,
  recordTmdbAnswers,
  type FactCounts,
  type LetterboxdReport,
} from './letterboxd.ts'
import { rowKey } from './letterboxd-export.ts'
import { storedImports, storeImport } from './stored.ts'
import { tasteChange, tasteSnapshot, type TasteChange } from './taste-change.ts'

/** How many rows the preview shows. */
export const PREVIEW_ROWS = 20

export type PreviewStatus = 'resolved' | 'queued' | 'outside'

export interface PreviewRow extends CsvMappedRow {
  /** The Catálogo's film; null when it waits for the queue or is outside. */
  readonly film: {
    readonly id: string
    /** The Brazilian title, else the original. */
    readonly title: string
    /** The original title when it differs from `title`. */
    readonly originalTitle: string | null
    readonly year: number | null
  } | null
  /** `queued`: no film yet by its title; Wikidata, TMDB or the Dono may
   * still find it. `outside`: an IMDb id the Catálogo does not have. */
  readonly status: PreviewStatus
}

export interface CsvPreview {
  /** The first `PREVIEW_ROWS` rows. */
  readonly rows: readonly PreviewRow[]
  /** Every row that names a film. */
  readonly total: number
  readonly counts: Readonly<Record<PreviewStatus, number>>
}

/** A film named by an IMDb id the Catálogo does not have. */
export interface CsvOutside {
  readonly film: string
  readonly title: string | null
}

export interface CsvImported extends LetterboxdReport {
  readonly dryRun: false
  readonly preview: CsvPreview
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file, with the same mapping, had been imported
   * that day. */
  readonly newFile: boolean
  readonly facts: FactCounts
  readonly newFacts: FactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly outsideCatalog: readonly CsvOutside[]
  readonly warnings: readonly string[]
  readonly attributions: readonly (typeof TMDB_ATTRIBUTION)[]
}

export interface CsvDryRun {
  readonly dryRun: true
  readonly preview: CsvPreview
}

export interface CsvImportInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the Fonte's, and the one a newer import
   * replaces. */
  readonly original: string
  readonly content: Uint8Array
  readonly mapping: CsvMapping
  /** Who asked: the commit's author. */
  readonly author: Author
  /** Only the preview: nothing written. */
  readonly dryRun?: boolean | undefined
}

/** The film by the display rule of `catalog/title.ts`: the Brazilian
 * title, and the original when it differs. */
const filmOf = (db: Connection, id: string) =>
  Effect.map(
    db.get(
      `SELECT f.id, f.ano, ${titleColumnsSql('f')} FROM filmes f WHERE f.id = ?`,
      id,
    ),
    (row) =>
      row && {
        id: String(row.id),
        ...titlesOfRow(row),
        year: row.ano === null ? null : Number(row.ano),
      },
  )

/** Each row's film by its id or its title, offline. */
const previewRows = (
  db: Connection,
  rows: readonly CsvMappedRow[],
): Effect.Effect<PreviewRow[], SqliteError> =>
  Effect.gen(function* () {
    const titled = rows.flatMap((row) =>
      row.imdb === null && row.title !== null && row.year !== null
        ? [{ title: row.title, year: row.year }]
        : [],
    )
    const byTitle = yield* filmsByTitle(db, titled)
    return yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const id =
          row.imdb ??
          (row.title !== null && row.year !== null
            ? byTitle.get(titledKey({ title: row.title, year: row.year }))
            : undefined)
        const film = id === undefined ? null : yield* filmOf(db, id)
        const status: PreviewStatus =
          film !== null && film !== undefined
            ? 'resolved'
            : row.imdb === null
              ? 'queued'
              : 'outside'
        return { ...row, film: film ?? null, status }
      }),
    )
  })

const previewOf = (
  db: Connection,
  rows: readonly CsvMappedRow[],
): Effect.Effect<CsvPreview, SqliteError> =>
  Effect.map(previewRows(db, rows), (all) => ({
    rows: all.slice(0, PREVIEW_ROWS),
    total: all.length,
    counts: {
      resolved: all.filter((r) => r.status === 'resolved').length,
      queued: all.filter((r) => r.status === 'queued').length,
      outside: all.filter((r) => r.status === 'outside').length,
    },
  }))

const outsideOf = (
  db: Connection,
  rows: readonly CsvMappedRow[],
): Effect.Effect<CsvOutside[], SqliteError> =>
  Effect.gen(function* () {
    const outside = new Map<string, CsvOutside>()
    for (const row of rows)
      if (
        row.imdb &&
        !outside.has(row.imdb) &&
        !(yield* inCatalog(db, row.imdb))
      )
        outside.set(row.imdb, { film: row.imdb, title: row.title })
    return [...outside.values()]
  })

const difference = (after: FactCounts, before: FactCounts): FactCounts => ({
  ratings: after.ratings - before.ratings,
  seen: after.seen - before.seen,
  stated: after.stated - before.stated,
  watchlist: after.watchlist - before.watchlist,
})

/** Keeps the document and reloads the Fatos of Letterboxd's loader. */
const write = (
  input: CsvImportInput,
  document: CsvDocument,
  rows: readonly CsvMappedRow[],
): Effect.Effect<
  CsvImported,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.flatMap(DataStore, (writer) =>
    writer.transaction(
      {
        author: input.author,
        message: `import ${CSV_KIND} ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* countFacts(db, person.slug, CSV_KIND)
          const taste = yield* tasteSnapshot(db, person.slug)
          const fresh = rows.map((row) => letterboxdRowOf(row, document))
          const all = [...(yield* personLetterboxdRows(person)), ...fresh]
          const { resolutions, usedTmdb } = yield* recordTmdbAnswers(db, all)
          const stored = yield* storeImport(
            person,
            CSV_KIND,
            input.original,
            encodeCsvDocument(document),
            'json',
          )
          yield* loadLetterboxd(db, resolutions)
          const after = yield* countFacts(db, person.slug, CSV_KIND)
          const ids = new Set(fresh.filter((r) => !r.imdb).map(rowKey))
          const report = yield* letterboxdReport(db, person.slug, ids)
          return {
            ...report,
            dryRun: false as const,
            preview: yield* previewOf(db, rows),
            file: stored.file,
            newFile: stored.new,
            facts: after,
            newFacts: difference(after, before),
            changes: yield* tasteChange(db, person.slug, CSV_KIND, taste),
            outsideCatalog: yield* outsideOf(db, rows),
            warnings: yield* (yield* Run).warnings,
            attributions:
              usedTmdb || report.resolved.tmdb > 0 ? [TMDB_ATTRIBUTION] : [],
          }
        }),
    ),
  )

/** Imports a Pessoa's CSV as she mapped it, or, with `dryRun`, only shows
 * its first rows resolved. */
export const importMappedCsv = (
  input: CsvImportInput,
): Effect.Effect<
  CsvImported | CsvDryRun,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const document: CsvDocument = {
      name: input.original,
      mapping: input.mapping,
      importedOn: (yield* Run).today,
      text: csvText(input.content),
    }
    const rows = yield* attempt(() => readCsvDocument(document))
    if (!input.dryRun) return yield* write(input, document, rows)
    yield* resolvePerson(input.person)
    const preview = yield* (yield* Sqlite).read((db) => previewOf(db, rows))
    return { dryRun: true as const, preview }
  })

/** The films of all her CSVs named by an IMDb id the Catálogo does not
 * have (#348); the titles went through the queue. */
export const csvLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const documents = yield* storedImports(person, CSV_KIND, (path, content) =>
      attempt(() => decodeCsvDocument(basename(path), content)),
    )
    const rows = yield* attempt(() =>
      newestByName(documents).flatMap(readCsvDocument),
    )
    const years = new Map(rows.map((row) => [row.imdb, row.year]))
    return (yield* outsideOf(db, rows)).map(({ film, title }) =>
      leftOutFilm({ name: title, year: years.get(film), imdb: film }),
    )
  })
