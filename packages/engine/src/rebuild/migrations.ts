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

import {
  existsSync,
  linkSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { backup, DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { Effect } from 'effect'
import { engineError, EngineError } from '../runtime/EngineError.ts'
import {
  type Connection,
  type SqliteError,
  withDatabaseFile,
} from '../sqlite/Sqlite.ts'
import { SCHEMA_VERSION } from './schema-version.ts'
import { loadTitleNames } from './title-names.ts'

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

const EPISODES_IMDB = `CREATE TABLE episodios_imdb (
    episodio_id TEXT PRIMARY KEY REFERENCES episodios(id) ON DELETE CASCADE,
    titulo_original TEXT,
    nota_imdb REAL
) WITHOUT ROWID;`

/** Hand-written migrations for the derived database. Keep each `from` unique
 * so every live version has at most one deterministic path to
 * `SCHEMA_VERSION`. */
export const SCHEMA_MIGRATIONS: ReadonlyArray<SchemaMigration> = [
  {
    // One count of what a Pessoa saw (#2959): `watch_facts`, and `assistidas` over it. Views alone, no data.
    from: 68718037,
    to: 144262024,
    sql: `DROP VIEW assistidas;
CREATE VIEW watch_facts AS
SELECT j.fato_id, j.pessoa, j.filme_id, j.data, j.fonte, j.sessao, NULL AS nota,
       CASE WHEN j.assistida <> '' THEN j.assistida
            WHEN j.sessao IS NULL
             AND (j.fato_id LIKE 'netflix:%' OR j.fato_id LIKE 'csv:%'
                  OR (j.fonte = 'Stremio' AND j.fato_id LIKE 'vistos:%'))
            THEN j.data END AS day,
       max(j.reprise, coalesce(w.rewatched, 0)) AS marcada,
       j.fato_id IN (SELECT fato_id FROM private_facts) AS privada
FROM ja_visto j LEFT JOIN watch_notes w ON w.fato_id = j.fato_id
UNION ALL
SELECT n.fato_id, n.pessoa, n.filme_id, n.data, n.fonte, n.sessao, n.nota,
       CASE WHEN n.assistida <> '' THEN n.assistida
            WHEN n.sessao IS NULL AND n.fonte = 'Stremio'
             AND n.fato_id LIKE 'vistos:%'
            THEN n.data END,
       coalesce(w.rewatched, 0),
       n.fato_id IN (SELECT fato_id FROM private_facts)
FROM notas n LEFT JOIN watch_notes w ON w.fato_id = n.fato_id
WHERE n.tipo = 'nota' AND n.par_a_par = 0
  AND n.fato_id NOT LIKE 'notas_de_episodios:%';

CREATE VIEW assistidas AS
WITH dias AS (
    SELECT pessoa, filme_id, day AS data, min(fonte) AS fonte,
           max(marcada) AS marcada, min(privada) AS privada
    FROM watch_facts WHERE day IS NOT NULL GROUP BY pessoa, filme_id, day
)
SELECT pessoa, filme_id, data, fonte,
       CASE WHEN marcada = 1
              OR row_number() OVER (PARTITION BY pessoa, filme_id ORDER BY data) > 1
            THEN 1 ELSE 0 END AS reprise,
       privada
FROM dias;`,
  },
  {
    // The names TMDB gives the episodes (#3790). Empty, as a rebuild leaves it: the app fills it.
    from: 144262024,
    to: 248215485,
    sql: `CREATE TABLE nomes_de_episodios (
    episodio_id TEXT PRIMARY KEY REFERENCES episodios(id),
    titulo      TEXT NOT NULL
) WITHOUT ROWID;`,
  },
  {
    // Empty on purpose: no table here holds an episode's rating or original
    // title. The weekly rebuild (#4075) fills it from the IMDb's dumps, and
    // until then a card leaves both out (#4413).
    from: 69262597,
    to: 153115146,
    sql: EPISODES_IMDB,
  },
  {
    // The other names of a title and the pair each Pessoa reads (#4187), from what the Catálogo already has. Nobody has
    // chosen yet. Only a rebuild from title.basics recovers the adult flags left out before #4185.
    from: 153115146,
    to: 232850209,
    run: (db) =>
      Effect.andThen(
        db.exec(`ALTER TABLE filmes ADD COLUMN titulo_en TEXT;
ALTER TABLE filmes ADD COLUMN titulo_romaji TEXT;
ALTER TABLE pessoas ADD COLUMN nomes TEXT;
CREATE TABLE siglas_de_titulos (
    sigla    TEXT NOT NULL,
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    PRIMARY KEY (sigla, filme_id)
) WITHOUT ROWID;
CREATE INDEX adultos_por_filme ON adultos(filme_id);`),
        loadTitleNames(db),
      ),
  },
  {
    // The anime branch before the episode calendar joined it: databases of development only.
    from: 224498604,
    to: 232850209,
    sql: EPISODES_IMDB,
  },
]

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
  if (!existsSync(path))
    throw engineError('missing_database', `Database not found at ${path}.`)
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
export const inspectDatabaseSchema = (
  path: string,
  {
    target = SCHEMA_VERSION,
    migrations = SCHEMA_MIGRATIONS,
  }: {
    readonly target?: number
    readonly migrations?: ReadonlyArray<SchemaMigration>
  } = {},
) =>
  attempt((): DatabaseSchemaStatus => {
    validateMigrations(migrations)
    const from = readUserVersion(path)
    if (from === target)
      return { status: 'up_to_date', from, to: target, steps: 0 }
    const steps = findMigrationPath(from, target, migrations)
    if (steps === null)
      return { status: 'rebuild_required', from, to: target, steps: 0 }
    return { status: 'migratable', from, to: target, steps: steps.length }
  })

const removeWithCompanions = (path: string): void => {
  for (const suffix of ['', '-wal', '-shm', '-journal'])
    rmSync(`${path}${suffix}`, { force: true })
}

function assertUnused(path: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal'])
    if (existsSync(path + suffix))
      throw new Error(`Destination database already exists: ${path + suffix}`)
}

const failure = (error: unknown) =>
  error instanceof EngineError
    ? error
    : engineError(
        'internal',
        error instanceof Error ? error.message : String(error),
      )
const attempt = <A>(run: () => A) => Effect.try({ try: run, catch: failure })
// SQLite online backup includes committed WAL pages without checkpointing the source.
const copyDatabaseFile = (source: string, destination: string) =>
  Effect.acquireUseRelease(
    attempt(
      () =>
        new DatabaseSync(source, { readOnly: true, timeout: BUSY_TIMEOUT_MS }),
    ),
    (db) =>
      Effect.tryPromise({ try: () => backup(db, destination), catch: failure }),
    (db) => attempt(() => db.close()),
  )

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
        return yield* engineError(
          'internal',
          `Migrated database stamped version ${stamped}, expected ${target}.`,
        )
      const check = yield* db.all('PRAGMA quick_check')
      const problems = check
        .map((row) => String(row['quick_check'] ?? ''))
        .filter((value) => value !== 'ok')
      if (problems.length > 0)
        return yield* engineError(
          'internal',
          `Migrated database failed quick_check: ${problems.join('; ')}`,
        )
      yield* db.exec('PRAGMA journal_mode = WAL')
    }),
  )

/** Copies `source` coherently (including WAL) to a temporary `.part` file,
 * applies the migration path to `target`, verifies integrity, and atomically
 * publishes it at `destination`. Never modifies `source`; fails closed and
 * removes partial files on any error. */
export const copyAndMigrateDatabase = Effect.fnUntraced(function* ({
  source,
  destination,
  target = SCHEMA_VERSION,
  migrations = SCHEMA_MIGRATIONS,
}: {
  readonly source: string
  readonly destination: string
  readonly target?: number
  readonly migrations?: ReadonlyArray<SchemaMigration>
}) {
  if (resolve(source) === resolve(destination))
    return yield* engineError(
      'internal',
      'Source and destination database paths must not be the same.',
    )
  yield* attempt(() => assertUnused(destination))
  const from = yield* attempt(() => readUserVersion(source))
  const steps = yield* attempt(() =>
    findMigrationPath(from, target, migrations),
  )
  if (!steps)
    return yield* engineError(
      'outdated_database',
      `No migration from schema ${from} to ${target}. Rebuild required.`,
    )
  if (!steps.length)
    return { status: 'up_to_date', from, to: target, steps: 0 } as const
  const part = `${destination}.part`
  yield* Effect.acquireUseRelease(
    attempt(() => {
      mkdirSync(dirname(resolve(destination)), { recursive: true })
      assertUnused(part)
      writeFileSync(part, '', { flag: 'wx' })
    }),
    () =>
      Effect.gen(function* () {
        yield* copyDatabaseFile(source, part)
        yield* applySteps(part, steps, target)
        yield* attempt(() => {
          assertUnused(destination)
          linkSync(part, destination)
        })
      }),
    () => attempt(() => removeWithCompanions(part)),
  )
  return { status: 'migrated', from, to: target, steps: steps.length } as const
})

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

// FTS5 exposes the content table even when MATCH still uses old trigrams.
// rank=1 checks the index against external content. The command requires
// write access, so run it on disposable SQLite backups of both fixtures.
function checkSearch(
  db: DatabaseSync,
  tables: ReadonlyMap<string, string>,
  side: string,
  differences: string[],
) {
  for (const [name, sql] of tables) {
    if (!/\bUSING fts5\b/i.test(sql)) continue
    const id = quoteId(name)
    try {
      db.exec(`INSERT INTO ${id}(${id}, rank) VALUES('integrity-check', 1)`)
    } catch {
      differences.push(
        `FTS5 integrity check failed for ${name} in ${side} database`,
      )
    }
  }
}

/** Compares a migrated database against a freshly rebuilt one: `user_version`,
 * tables (columns and every row), explicit indexes, views (SQL and rows),
 * triggers, and virtual tables (SQL, content and FTS docsize count). */
export const compareDatabases = (migrated: string, fresh: string) =>
  Effect.acquireUseRelease(
    attempt(() => mkdtempSync(join(tmpdir(), 'migration-compare-'))),
    (folder) =>
      Effect.gen(function* () {
        const left = join(folder, 'migrated.sqlite')
        const right = join(folder, 'fresh.sqlite')
        yield* copyDatabaseFile(migrated, left)
        yield* copyDatabaseFile(fresh, right)
        return yield* attempt(() => compareCopies(left, right))
      }),
    (folder) => attempt(() => rmSync(folder, { recursive: true, force: true })),
  )

function withCopy<A>(path: string, read: (db: DatabaseSync) => A) {
  const db = new DatabaseSync(path, {
    readBigInts: true,
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    return read(db)
  } finally {
    db.close()
  }
}

function compareCopies(
  migratedPath: string,
  freshPath: string,
): DatabaseComparison {
  return withCopy(migratedPath, (migratedDb) =>
    withCopy(freshPath, (freshDb) => {
      const differences: string[] = []

      const migrated = readSchema(migratedDb)
      const fresh = readSchema(freshDb)
      checkSearch(migratedDb, migrated.table, 'migrated', differences)
      checkSearch(freshDb, fresh.table, 'fresh', differences)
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

      compareRelations(migratedDb, freshDb, migrated, fresh, differences)
      return { equal: differences.length === 0, differences }
    }),
  )
}

function compareRelations(
  migratedDb: DatabaseSync,
  freshDb: DatabaseSync,
  migrated: ReturnType<typeof readSchema>,
  fresh: ReturnType<typeof readSchema>,
  differences: string[],
) {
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
}
