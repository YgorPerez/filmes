// Hand-written incremental migrations for the derived SQLite database (#1834).
//
// When `rebuild/schema/**/*.sql` changes and `SCHEMA_VERSION` moves to its new
// hash, a PR may append a migration here from the previous `SCHEMA_VERSION` to
// the new one, either as SQL (`sql`) or as TypeScript (`run`, with all engine
// SQL functions registered). TypeScript, not loose `.sql` files, so the
// bundled ops script in the Docker image carries every migration (as
// `users.sqlite` does in `data/DataStore.ts`).
//
// Migrations are optional: when no path connects the live database's version
// to `SCHEMA_VERSION`, the deploy refuses and `pnpm db:publish --build`
// rebuilds from scratch as before.

import { existsSync, linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { backup, DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { Effect } from 'effect'
import type { EngineError } from '../runtime/EngineError.ts'
import {
  type Connection,
  type SqliteError,
  withDatabaseFile,
} from '../sqlite/Sqlite.ts'
import { SCHEMA_VERSION } from './schema-version.ts'

/** One migration step from `from` to `to`: either SQL statements or a
 * TypeScript Effect over the engine's SQLite `Connection`. */
export type SchemaMigration =
  | {
      readonly from: number
      readonly to: number
      readonly sql: string
    }
  | {
      readonly from: number
      readonly to: number
      readonly run: (
        db: Connection,
      ) => Effect.Effect<void, EngineError | SqliteError>
    }

/** Hand-written migrations for the derived database. Keep each `from` unique
 * so every live version has at most one deterministic path to
 * `SCHEMA_VERSION`. */
export const SCHEMA_MIGRATIONS: ReadonlyArray<SchemaMigration> = []

export interface DatabaseSchemaStatus {
  readonly status: 'up_to_date' | 'migratable' | 'rebuild_required'
  readonly from: number
  readonly to: number
  readonly steps: number
}

export interface DatabaseMigrationResult {
  readonly status: 'up_to_date' | 'migrated'
  readonly from: number
  readonly to: number
  readonly steps: number
}

export interface DatabaseComparison {
  readonly equal: boolean
  readonly differences: ReadonlyArray<string>
}

const BUSY_TIMEOUT_MS = 5000
const MAX_SQLITE_VERSION = 0x7fffffff

const isValidVersion = (version: number): boolean =>
  Number.isSafeInteger(version) && version > 0 && version <= MAX_SQLITE_VERSION

/** Fails closed if `migrations` has invalid versions, duplicate `from`
 * versions, self-edges, or cycles. */
export function validateMigrations(
  migrations: ReadonlyArray<SchemaMigration>,
): void {
  const byFrom = new Map<number, SchemaMigration>()
  for (const migration of migrations) {
    if (!isValidVersion(migration.from) || !isValidVersion(migration.to))
      throw new Error(
        `Invalid schema migration version (${migration.from} -> ${migration.to}).`,
      )
    if (migration.from === migration.to)
      throw new Error(
        `Schema migration has the same source and target version (${migration.from}).`,
      )
    if (byFrom.has(migration.from))
      throw new Error(
        `Duplicate schema migration from version ${migration.from}.`,
      )
    byFrom.set(migration.from, migration)
  }
  for (const start of byFrom.keys()) {
    const seen = new Set<number>()
    let cursor: number | undefined = start
    while (cursor !== undefined) {
      if (seen.has(cursor))
        throw new Error(`Schema migration cycle detected at version ${cursor}.`)
      seen.add(cursor)
      cursor = byFrom.get(cursor)?.to
    }
  }
}

/** Deterministic path from `from` to `target`, or `null` when none exists. */
export function findMigrationPath(
  from: number,
  target: number = SCHEMA_VERSION,
  migrations: ReadonlyArray<SchemaMigration> = SCHEMA_MIGRATIONS,
): ReadonlyArray<SchemaMigration> | null {
  validateMigrations(migrations)
  if (from === target) return []
  const byFrom = new Map(migrations.map((m) => [m.from, m]))
  const path: SchemaMigration[] = []
  let cursor = from
  while (cursor !== target) {
    const step = byFrom.get(cursor)
    if (step === undefined) return null
    path.push(step)
    cursor = step.to
  }
  return path
}

/** Reads `PRAGMA user_version` from a database opened read-only (sees
 * committed WAL pages too). */
const readUserVersion = (path: string): number => {
  if (!existsSync(path)) throw new Error(`Database not found at ${path}.`)
  const db = new DatabaseSync(path, {
    readOnly: true,
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    return Number(
      db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0,
    )
  } finally {
    db.close()
  }
}

/** Reports whether `path` already matches `target`, can be migrated to it,
 * or requires a full rebuild. */
export function inspectDatabaseSchema(
  path: string,
  {
    target = SCHEMA_VERSION,
    migrations = SCHEMA_MIGRATIONS,
  }: {
    readonly target?: number
    readonly migrations?: ReadonlyArray<SchemaMigration>
  } = {},
): DatabaseSchemaStatus {
  validateMigrations(migrations)
  const from = readUserVersion(path)
  if (from === target)
    return { status: 'up_to_date', from, to: target, steps: 0 }
  const steps = findMigrationPath(from, target, migrations)
  if (steps === null)
    return { status: 'rebuild_required', from, to: target, steps: 0 }
  return { status: 'migratable', from, to: target, steps: steps.length }
}

const removeWithCompanions = (path: string): void => {
  for (const suffix of ['', '-wal', '-shm', '-journal'])
    rmSync(`${path}${suffix}`, { force: true })
}

function assertUnused(path: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal'])
    if (existsSync(path + suffix))
      throw new Error(`Destination database already exists: ${path + suffix}`)
}

/** Coherent copy of a live SQLite database (including uncheckpointed WAL
 * pages) using SQLite's online backup API on a read-only handle. */
async function copyDatabaseFile(
  source: string,
  destination: string,
): Promise<void> {
  if (resolve(source) === resolve(destination))
    throw new Error(
      'Source and destination database paths must not be the same.',
    )
  const src = new DatabaseSync(source, {
    readOnly: true,
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    await backup(src, destination)
  } finally {
    src.close()
  }
}

/** Applies `steps` inside one write transaction, verifies `user_version` and
 * `PRAGMA quick_check`, and leaves the database in WAL mode. */
const applySteps = (
  path: string,
  steps: ReadonlyArray<SchemaMigration>,
  target: number,
): Effect.Effect<void, EngineError | SqliteError> =>
  withDatabaseFile(path, (db) =>
    Effect.gen(function* () {
      yield* db.exec('BEGIN IMMEDIATE')
      for (const step of steps) {
        if ('sql' in step) yield* db.exec(step.sql)
        else yield* step.run(db)
        yield* db.exec(`PRAGMA user_version = ${step.to}`)
      }
      yield* db.exec('COMMIT')
      const stamped = Number(
        (yield* db.get('PRAGMA user_version'))?.['user_version'] ?? 0,
      )
      if (stamped !== target)
        return yield* Effect.die(
          new Error(
            `Migrated database stamped version ${stamped}, expected ${target}.`,
          ),
        )
      const check = yield* db.all('PRAGMA quick_check')
      const problems = check
        .map((row) => String(row['quick_check'] ?? ''))
        .filter((value) => value !== 'ok')
      if (problems.length > 0)
        return yield* Effect.die(
          new Error(
            `Migrated database failed quick_check: ${problems.join('; ')}`,
          ),
        )
      yield* db.exec('PRAGMA journal_mode = WAL')
    }),
  )

/** Copies `source` coherently (including WAL) to a temporary `.part` file,
 * applies the migration path to `target`, verifies integrity, and atomically
 * publishes it at `destination`. Never modifies `source`; fails closed and
 * removes partial files on any error. */
export async function copyAndMigrateDatabase({
  source,
  destination,
  target = SCHEMA_VERSION,
  migrations = SCHEMA_MIGRATIONS,
}: {
  readonly source: string
  readonly destination: string
  readonly target?: number
  readonly migrations?: ReadonlyArray<SchemaMigration>
}): Promise<DatabaseMigrationResult> {
  if (resolve(source) === resolve(destination))
    throw new Error(
      'Source and destination database paths must not be the same.',
    )
  assertUnused(destination)

  const status = inspectDatabaseSchema(source, { target, migrations })
  if (status.status === 'up_to_date')
    return { status: 'up_to_date', from: status.from, to: target, steps: 0 }
  if (status.status === 'rebuild_required')
    throw new Error(
      `No migration from schema ${status.from} to ${target}; rebuild required.`,
    )

  const steps = findMigrationPath(status.from, target, migrations)
  if (steps === null || steps.length === 0)
    throw new Error(
      `No migration from schema ${status.from} to ${target}; rebuild required.`,
    )

  mkdirSync(dirname(resolve(destination)), { recursive: true })
  const part = `${destination}.part`
  assertUnused(part)
  writeFileSync(part, '', { flag: 'wx' })
  try {
    await copyDatabaseFile(source, part)
    await Effect.runPromise(applySteps(part, steps, target))
    assertUnused(destination)
    linkSync(part, destination)
    return {
      status: 'migrated',
      from: status.from,
      to: target,
      steps: steps.length,
    }
  } finally {
    removeWithCompanions(part)
  }
}

// --- Table-by-table database comparison (for CI migration verification) ------

const quoteId = (name: string): string => `"${name.replaceAll('"', '""')}"`

const normalizeSql = (sql: string | null): string =>
  // Preserve quoted literals while ignoring formatting around punctuation.
  (sql ?? '')
    .match(/'(?:''|[^'])*'|"(?:""|[^"])*"|[\w$]+|[^\s]/gu)
    ?.join(' ') ?? ''

const serializeCell = (value: SQLOutputValue | undefined): string => {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'bigint') return `i:${value}`
  if (typeof value === 'number')
    return `r:${Object.is(value, -0) ? '0' : String(value)}`
  if (typeof value === 'string') return `t:${JSON.stringify(value)}`
  if (value instanceof Uint8Array)
    return `b:${Buffer.from(value).toString('hex')}`
  return `u:${String(value)}`
}

const sortedRows = (db: DatabaseSync, relation: string): string[] => {
  const statement = db.prepare(`SELECT * FROM ${quoteId(relation)}`)
  statement.setReturnArrays(true)
  const rows = statement.all() as unknown as ReadonlyArray<
    ReadonlyArray<SQLOutputValue>
  >
  return rows.map((row) => row.map(serializeCell).join('\t')).sort()
}

// FTS segment layout can differ after incremental updates. Compare the
// virtual rows and document sizes, leaving physical segments out.
function readSchema(db: DatabaseSync) {
  const objects = db
    .prepare(`
    SELECT m.type, m.name, m.sql
    FROM sqlite_schema m
    LEFT JOIN pragma_table_list p ON p.schema = 'main' AND p.name = m.name
    WHERE m.name NOT GLOB 'sqlite_*' AND m.sql IS NOT NULL
      AND (p.type IS NOT 'shadow' OR m.name GLOB '*_docsize')
    ORDER BY m.type, m.name
  `)
    .all()
  const definitions = (type: string) =>
    new Map(
      objects
        .filter((row) => row['type'] === type)
        .map((row) => [String(row['name']), normalizeSql(String(row['sql']))]),
    )
  return {
    table: definitions('table'),
    index: definitions('index'),
    view: definitions('view'),
    trigger: definitions('trigger'),
  }
}

const diffNamedMap = (
  kind: string,
  migrated: ReadonlyMap<string, string>,
  fresh: ReadonlyMap<string, string>,
  differences: string[],
): void => {
  const names = [...new Set([...migrated.keys(), ...fresh.keys()])].sort()
  for (const name of names) {
    const m = migrated.get(name)
    const f = fresh.get(name)
    if (m === undefined)
      differences.push(`${kind} "${name}" missing in migrated database`)
    else if (f === undefined)
      differences.push(`${kind} "${name}" extra in migrated database`)
    else if (m !== f)
      differences.push(
        `${kind} "${name}" differs:\n  migrated: ${m}\n  fresh:    ${f}`,
      )
  }
}

const diffRows = (
  kind: string,
  name: string,
  migratedDb: DatabaseSync,
  freshDb: DatabaseSync,
  differences: string[],
): void => {
  const migrated = sortedRows(migratedDb, name)
  const fresh = sortedRows(freshDb, name)
  if (migrated.length !== fresh.length) {
    differences.push(
      `${kind} "${name}" row count differs: migrated has ${migrated.length}, fresh has ${fresh.length}`,
    )
    return
  }
  for (let i = 0; i < migrated.length; i += 1) {
    if (migrated[i] !== fresh[i]) {
      differences.push(
        `${kind} "${name}" row ${i} differs:\n  migrated: ${migrated[i]}\n  fresh:    ${fresh[i]}`,
      )
      return
    }
  }
}

/** Compares a migrated database against a freshly rebuilt one: `user_version`,
 * tables (columns and every row), explicit indexes, views (SQL and rows),
 * triggers, and virtual tables (SQL, content and FTS docsize count). */
export function compareDatabases(
  migratedPath: string,
  freshPath: string,
): DatabaseComparison {
  const migratedDb = new DatabaseSync(migratedPath, {
    readOnly: true,
    readBigInts: true,
    timeout: BUSY_TIMEOUT_MS,
  })
  const freshDb = new DatabaseSync(freshPath, {
    readOnly: true,
    readBigInts: true,
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    const differences: string[] = []

    const migratedVersion = Number(
      migratedDb.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0,
    )
    const freshVersion = Number(
      freshDb.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0,
    )
    if (migratedVersion !== freshVersion)
      differences.push(
        `user_version differs: migrated is ${migratedVersion}, fresh is ${freshVersion}`,
      )

    const migrated = readSchema(migratedDb)
    const fresh = readSchema(freshDb)
    for (const kind of ['table', 'view', 'index', 'trigger'] as const) {
      diffNamedMap(
        kind === 'table' ? 'table schema' : kind,
        migrated[kind],
        fresh[kind],
        differences,
      )
      if (kind === 'table' || kind === 'view')
        for (const [name, sql] of migrated[kind])
          if (fresh[kind].get(name) === sql)
            diffRows(kind, name, migratedDb, freshDb, differences)
    }

    return { equal: differences.length === 0, differences }
  } finally {
    migratedDb.close()
    freshDb.close()
  }
}
