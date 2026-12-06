// The Netflix import (#644): a profile's viewing history
// (`netflix-history.ts`). Its films go through the Letterboxd import's
// loader: a title one film of the Catálogo has whole, folded, is that film;
// any other waits in the same queue, so the Dono's decision on a title is
// one for every Pessoa and every import.
//
// The Fatos are Já vistos with a `netflix:...` fato_id and Fonte "Netflix
// de <name>", one per viewing day, with no Nota. The file holds the
// profile's whole history, so the newest one she imported replaces the
// earlier ones. The Letterboxd loader redoes them with its own, so the
// rebuild and the app's reload need no step of their own.
import { basename } from 'node:path'
import { Effect } from 'effect'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection, Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { attempt } from './attempt.ts'
import {
  countFacts,
  ensureLetterboxdTables,
  letterboxdReport,
  loadLetterboxd,
  recordTmdbAnswers,
  type FactCounts,
  type LetterboxdReport,
} from './letterboxd.ts'
import { rowKey } from './letterboxd-export.ts'
import {
  NETFLIX_KIND,
  readNetflixHistory,
  type NetflixHistory,
} from './netflix-history.ts'
import { storedImports, storeImport } from './stored.ts'
import { tasteChange, tasteSnapshot, type TasteChange } from './taste-change.ts'

/** Her Netflix Fatos, and the series rows her newest file left out. */
export interface NetflixFactCounts extends FactCounts {
  readonly series: number
}

/** Her newest Netflix history, the one in force; null without one. */
const newestHistory = (
  person: Person,
): Effect.Effect<NetflixHistory | null, EngineError, Environment | DataStore> =>
  Effect.map(
    storedImports(person, NETFLIX_KIND, (path, content) =>
      attempt(() => readNetflixHistory(basename(path), content)),
    ),
    (files) => files.at(-1) ?? null,
  )

export const netflixFactCounts = (
  db: Connection,
  person: Person,
): Effect.Effect<
  NetflixFactCounts,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const facts = yield* countFacts(db, person.slug, NETFLIX_KIND)
    const history = yield* newestHistory(person)
    return { ...facts, series: history?.series ?? 0 }
  })

/** What the file gave: the resolution report of its titles and the
 * Fatos. */
export interface NetflixImport extends LetterboxdReport {
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: FactCounts
  readonly newFacts: FactCounts
  /** What she sees on her Notas: films seen for the first time (#274). */
  readonly changes: TasteChange
  /** The series rows the file left out. */
  readonly series: number
  readonly warnings: readonly string[]
}

export interface NetflixImportInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

const difference = (after: FactCounts, before: FactCounts): FactCounts => ({
  ratings: after.ratings - before.ratings,
  seen: after.seen - before.seen,
  stated: after.stated - before.stated,
  watchlist: after.watchlist - before.watchlist,
})

/** Imports a Pessoa's Netflix history: keeps the file and reloads the
 * import Fatos, with this file's Já vistos in place of the earlier
 * file's. Nothing is asked of TMDB: a title without a year is the Dono's
 * to decide in the queue. */
export const importNetflix = (
  input: NetflixImportInput,
): Effect.Effect<
  NetflixImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const history = yield* attempt(() =>
      readNetflixHistory(input.original, input.content),
    )
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import ${NETFLIX_KIND} ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* ensureLetterboxdTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* countFacts(db, person.slug, NETFLIX_KIND)
          const taste = yield* tasteSnapshot(db, person.slug)
          const { resolutions } = yield* recordTmdbAnswers(db, history.rows)
          const stored = yield* storeImport(
            person,
            NETFLIX_KIND,
            input.original,
            input.content,
            'csv',
          )
          yield* loadLetterboxd(db, resolutions)
          const after = yield* countFacts(db, person.slug, NETFLIX_KIND)
          const ids = new Set(history.rows.map(rowKey))
          return {
            ...(yield* letterboxdReport(db, person.slug, ids)),
            file: stored.file,
            newFile: stored.new,
            facts: after,
            newFacts: difference(after, before),
            changes: yield* tasteChange(db, person.slug, NETFLIX_KIND, taste),
            series: history.series,
            warnings: yield* (yield* Run).warnings,
          }
        }),
    )
  })
