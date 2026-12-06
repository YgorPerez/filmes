// `reconstruir` (`banco/reconstrucao.py`): builds the database from nothing,
// the schema first, then the loading steps in order, into a temporary file
// next to `FILMES_BANCO`, and swaps it in at the end, so there is never a
// half-built database. The write lock is held throughout: a write that
// landed during the build would be lost by the swap.
//
// After the steps, `schema/compact/` moves the load's biggest tables into a
// smaller shape and a VACUUM gives the freed pages back (#891).
//
// The file comes out in WAL mode (#125), so a long read (`evaluate`) never
// blocks a write. The mode is switched after the build, not before: in WAL
// the one big transaction would first go whole into the `-wal`. Closing the
// file checkpoints it, so the swap moves one file, and the `-wal`/`-shm` the
// old database left beside the target go first: SQLite would read them as
// the new file's.

import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import {
  basename,
  dirname,
  join,
  relative,
  resolve,
  isAbsolute,
} from 'node:path'
import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import {
  Sqlite,
  withDatabaseFile,
  type Connection,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { applyCompaction, applySchema } from './schema.ts'
import { STEPS } from './steps/index.ts'
import type { DataStore } from '../data/DataStore.ts'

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

const build = (db: Connection) =>
  Effect.gen(function* () {
    yield* applySchema(db)
    yield* db.exec('BEGIN')
    for (const step of STEPS) yield* step.load(db)
    yield* applyCompaction(db)
    yield* db.exec('COMMIT')
    // The compaction dropped the load's big tables: without this their pages
    // stay in the file as free space (#891).
    yield* db.exec('VACUUM')
    const tables = yield* countTables(db)
    yield* db.exec('PRAGMA journal_mode = WAL')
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
  Environment | Sqlite | DataStore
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
  return yield* (yield* Sqlite).exclusive(
    Effect.acquireUseRelease(
      Effect.succeed(temporary),
      (file) =>
        Effect.gen(function* () {
          const tables = yield* withDatabaseFile(file, build)
          yield* removeCompanions(target)
          yield* Effect.sync(() => renameSync(file, target))
          return { database: target, tables }
        }),
      (file) => Effect.sync(() => rmSync(file, { force: true })),
    ),
  )
})
