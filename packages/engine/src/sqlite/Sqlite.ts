import {
  Deferred,
  Effect,
  Context,
  Layer,
  Schema,
  Semaphore,
  type Scope,
  Exit,
  Request,
  RequestResolver,
  Schedule,
} from 'effect'
import {
  type SQLInputValue,
  type SQLOutputValue,
  DatabaseSync,
  type StatementSync,
} from 'node:sqlite'
import { searchKey } from '../catalog/search-key.ts'
import {
  OtherReleasesToml,
  NO_RELEASES,
  readOtherReleases,
  RELEASE_FUNCTIONS,
  type OtherReleases,
} from '../catalog/shown-entry.ts'
import {
  checkTitleNames,
  DEFAULT_TITLE_NAMES,
  isDefaultNames,
  NAME_FUNCTIONS,
  NameReader,
  type TitleNames,
} from '../catalog/title-names.ts'
import { casefold } from '../compat/text.ts'
import { statSync } from 'node:fs'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { SCHEMA_VERSION } from '../rebuild/schema-version.ts'
import { observer } from './observer.ts'
import { AccountAccess, Owner } from '../runtime/Owner.ts'
import { CATALOG_FOLDER } from '../data/catalog-additions.ts'

// What the engine computes from the Catálogo alone, kept for as long as the database file is the same (#888, map
// #887): `Connection.memo`. The Tags populares, the tag vocabulary and the Parecença ranking of the Grade de
// sementes read millions of rows of the Tag Genome and the MovieLens tags, and nothing a Pessoa writes changes
// them: the Catálogo's tables change only with a new file, which `db:publish` (or a rebuild's `replace`) swaps in
// under a new identity. So each value is kept by its name and the identity of the file the pooled connection opened
// (path, device, inode, birth), and a new file computes it again. Unlike the cache of results (`ResultCache`,
// #890), a write does not drop it. Only a value that reads nothing but the Catálogo and the config goes here; the
// config does not change while the process runs.
//
// The one write to the Catálogo's tables in a file's life is a Título acrescentado (#2459, ADR 0018), and almost no
// value reads what it writes: it joins with no votes, so under every floor, and with no Aresta, IMDb genre, tag or
// MovieLens rating. Dropping them all made the app remake each one on its thread, and the site stopped for minutes
// (#5179). So a value outlives an addition, unless it is kept `untilJoin`: a value that reads `episodios`, the titles'
// names, the TMDB credits, the age ratings or the titles under the floor must be. A third title of a name ends a pair of
// `other_releases`, which every list reads: then nothing outlives it.
//
// One memo per `Sqlite` service, so per engine. It keeps at most `MEMO_ENTRIES` values, the least recently used
// leaving first. A connection opened for one use (an authorizer, TEMP tables, a rebuild's own file) keeps nothing.

/** How many values the memo keeps. */
const MEMO_ENTRIES = 256

/** Keeps `compute`'s value under `name` for the file the connection reads;
 * with `untilJoin`, only until a title joins the Catálogo. */
type Memo = <A, E, R>(
  name: string,
  compute: Effect.Effect<A, E, R>,
  until?: 'untilJoin',
) => Effect.Effect<A, E, R>

/** Values of a memo with their keys, which name the file: another file's are
 * never hit. */
export type KeptValues = ReadonlyArray<readonly [key: string, value: unknown]>

/** A memo shared by the pooled connections of one `Sqlite`; `memoFor(file, releases)`
 * is the memo of a connection to the file of that identity, which reads its
 * pairs with `releases`, and `forget` starts a new generation. */
function catalogMemo(): {
  readonly memoFor: (file: string, releases: () => OtherReleases) => Memo
  /** What it keeps for as long as the file is the same. */
  readonly lasting: () => KeptValues
  /** Keeps what `values` gives. Until then, whoever asks for one of `names`
   * waits for it. */
  readonly fill: <E, R>(
    names: ReadonlyArray<string>,
    values: Effect.Effect<KeptValues, E, R>,
  ) => Effect.Effect<void, E, R>
  readonly forget: () => void
  readonly generation: () => number
} {
  const kept = new Map<string, unknown>()
  let generation = 0
  const coming = new Map<string, Deferred.Deferred<void>>()
  // A read overtaken by a catalog addition may finish, but must not
  // put an obsolete candidate map back into the cache (#5315).
  const currentKey = (key: string) =>
    key.startsWith('\0') || key.startsWith(`${generation}\0`)
  const keep = (key: string, value: unknown) => {
    if (!currentKey(key)) return
    kept.delete(key)
    kept.set(key, value)
    for (const old of kept.keys()) {
      if (kept.size <= MEMO_ENTRIES) break
      kept.delete(old)
    }
  }
  let lastPairs: { of: OtherReleases; key: string } | undefined
  const pairsKey = (of: OtherReleases) => {
    if (lastPairs?.of !== of)
      lastPairs = {
        of,
        key: of.hidden.map((id) => `${id}>${of.shown(id)}`).join(),
      }
    return lastPairs.key
  }
  const memoFor =
    (file: string, releases: () => OtherReleases): Memo =>
    <A, E, R>(
      name: string,
      compute: Effect.Effect<A, E, R>,
      until?: 'untilJoin',
    ): Effect.Effect<A, E, R> =>
      Effect.suspend((): Effect.Effect<A, E, R> => {
        // Prefix only join-sensitive keys with the generation at the start.
        const age = until === undefined ? '' : generation
        const key = `${age}\0${file}\0${pairsKey(releases())}\0${name}`
        if (kept.has(key)) {
          const value = kept.get(key) as A
          keep(key, value)
          return Effect.succeed(value)
        }
        const filled = coming.get(name)
        if (filled !== undefined)
          return Effect.andThen(
            Deferred.await(filled),
            memoFor(file, releases)(name, compute, until),
          )
        return Effect.tap(compute, (value) =>
          Effect.sync(() => keep(key, value)),
        )
      })
  return {
    memoFor,
    lasting: () => [...kept].filter(([key]) => key.startsWith('\0')),
    fill: (names, values) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const filled = Deferred.makeUnsafe<void>()
          for (const name of names) coming.set(name, filled)
          return filled
        }),
        () =>
          Effect.map(values, (found) => {
            for (const [key, value] of found) keep(key, value)
          }),
        // Whatever did not come is computed by whoever asks.
        (filled) => {
          for (const name of names) coming.delete(name)
          return Deferred.succeed(filled, undefined)
        },
      ),
    forget: () => {
      generation += 1
      // The old generation can never be hit again. Keep shared rankings.
      for (const key of kept.keys()) if (!currentKey(key)) kept.delete(key)
    },
    generation: () => generation,
  }
}

/** The pairs of the Catálogo in the file a connection opened, read the first
 * time something asks and kept while `version` is the same. */
type ReadReleases = (db: DatabaseSync) => OtherReleases

const readReleases = (
  proven: (typeof OtherReleasesToml.Type)['works'],
  version: () => string = () => '',
): ReadReleases => {
  let kept:
    | { readonly version: string; readonly value: OtherReleases }
    | undefined
  return (db) => {
    const now = version()
    if (kept?.version !== now)
      kept = { version: now, value: readOtherReleases(db, proven) }
    return kept.value
  }
}

/** A file with no config at hand (a migration's): only the rule's pairs. */
const RULE_ALONE: ReadReleases = (db) => readOtherReleases(db, [])

/** Who chose which names to read (#4187), by slug: `pessoas.nomes`. */
type NameChoices = ReadonlyMap<string, TitleNames>
type ReadChoices = (db: DatabaseSync) => NameChoices

const readNameChoices: ReadChoices = (db) =>
  new Map(
    db
      .prepare('SELECT slug, nomes FROM pessoas WHERE nomes IS NOT NULL')
      .all()
      .flatMap((row) => {
        const names = checkTitleNames(JSON.parse(String(row['nomes'])))
        return typeof names === 'string'
          ? []
          : [[String(row['slug']), names] as const]
      }),
  )

/** A file outside the pool (a rebuild's, a migration's): nobody reads it, so
 * what it writes down has the names of who made no choice. */
const NOBODY: ReadChoices = () => new Map()

/** Whose statement a connection runs now, for the SQL functions of the names. */
interface Reader {
  names: () => TitleNames
}

const newReader = (): Reader => ({ names: () => DEFAULT_TITLE_NAMES })

/** The memo of a connection opened for one use: nothing is kept. */
const noMemo: Memo = (_name, compute) => compute

// The SQL functions every connection gets, as Python registered them with `create_function(...,
// deterministic=True)`. They throw where Python's `math` raised (a NULL, a value outside the domain), so a query
// fails the same way on both sides instead of returning -Infinity.
//
// `dobrar` is Python's `str.casefold` (`feedback` matches titles with it). `search_key` is the engine's own, for
// `searchCatalog`. A new function is one more entry here.

interface SqlFunction {
  readonly name: string
  readonly fn: (...args: SQLOutputValue[]) => SQLInputValue
}

const real = (name: string, value: SQLOutputValue | undefined): number => {
  if (typeof value !== 'number' && typeof value !== 'bigint')
    throw new TypeError(`${name}: must be real number, not ${String(value)}`)
  return Number(value)
}

const domainError = (name: string): Error =>
  new RangeError(`${name}: math domain error`)

export const SQL_FUNCTIONS: ReadonlyArray<SqlFunction> = [
  {
    name: 'ln',
    fn: (value) => {
      const x = real('ln', value)
      if (x <= 0) throw domainError('ln')
      return Math.log(x)
    },
  },
  {
    name: 'ln1p',
    fn: (value) => {
      const x = real('ln1p', value)
      if (x <= -1) throw domainError('ln1p')
      return Math.log1p(x)
    },
  },
  {
    // `lambda t: t.casefold() if t else t`
    name: 'dobrar',
    fn: (value) =>
      typeof value === 'string' && value !== '' ? casefold(value) : value,
  },
  {
    // The Catálogo search's matching text (`catalog/search-key.ts`); no Python
    // twin.
    name: 'search_key',
    fn: (value) => (typeof value === 'string' ? searchKey(value) : value),
  },
]

// The derived SQLite database (`FILMES_BANCO`), through `node:sqlite`. The Python engine builds it and keeps its
// schema, so tables and columns keep their Portuguese names until reconstruct is ported (ADR 0004).
//
// - `read` lends a read-only connection (`query_only`) from a pool the
//   process keeps: it opens one when none is idle and keeps up to
//   `MAX_IDLE_READERS` idle ones for the next reads (#889).
// - `write` lends the process's one read-write connection inside
//   `BEGIN IMMEDIATE`, commits when the use succeeds and rolls back when it
//   fails. One write at a time per process: the lock is held for the whole
//   use, so a ticket that writes a Markdown file and syncs the database does
//   both inside the same `write` (#76, "a process per command becomes a
//   long-lived server").
//
// Each connection is opened once: the functions of `functions.ts` are registered, the pragmas set (`cache_size`,
// `temp_store`, `mmap_size` from `FILMES_SQLITE_MMAP_MB`) and the stamp checked then, and its prepared statements
// are kept. Both fail with `missing_database` when the file is not there and with `outdated_database` when a
// rebuild of another schema made it (its `user_version`, `rebuild/schema-version.ts`).
//
// The file can be swapped under the process: `rebuild` renames a new file over it through `replace`, which closes
// every connection first, and another process can do the same. Each lend compares the file's identity (device,
// inode, birth time) with the one the pool opened; a new file closes the idle connections of the old one, a lent
// one closes when it comes back, and the next lend opens the new file.
//
// `version` stamps what a read can see, for the cache of read results (`ResultCache`, #890): the file's identity,
// its and its `-wal`'s change time and size (another process's write or swap), and a count of this process's
// writes, which every `write`, `exclusive` and `replace` bumps before and after it runs (filmes-dados and
// users.sqlite are written under the same lock).
//
// The database is in WAL mode (#125): readers never block the writer, so `evaluate`'s one read transaction of
// minutes leaves Feedback and imports alone. `rebuild` leaves its file in WAL, and the writer switches a file built
// before that (the mode is kept in the file). The `-wal` and `-shm` beside the file belong to it: a copy of the
// file alone may miss committed pages.

/** What SQLite itself refused: a bad query, a constraint, a busy database,
 * an action the authorizer denied. At an edge it is `internal`; a command
 * that runs SQL someone typed (`consultar`) catches it. */
export class SqliteError extends Schema.TaggedError<
  SqliteError,
  { readonly brand: unique symbol }
>()('SqliteError', {
  message: Schema.String,
  cause: Schema.Defect(),
}) {}

export type Row = Readonly<Record<string, SQLOutputValue>>

/** The database file is not there. */
export const missingDatabase = (path: string): EngineError =>
  engineError(
    'missing_database',
    `banco não encontrado em ${path}: rode \`pnpm db:publish --build\``,
  )

/** The file was built by another schema than this code's. */
const outdatedDatabase = (path: string): EngineError =>
  engineError(
    'outdated_database',
    `o banco em ${path} foi construído com outro schema: rode \`pnpm db:publish --build\``,
  )

export interface RunResult {
  readonly changes: number | bigint
  readonly lastInsertRowid: number | bigint
}

/** One open connection. Statements are prepared once per connection. */
export interface Connection {
  /** Every row. */
  readonly all: (
    sql: string,
    ...params: SQLInputValue[]
  ) => Effect.Effect<ReadonlyArray<Row>, SqliteError>
  /** Every row, read alone: `batchReads` neither joins it to other reads
   * nor keeps its rows. For a read that is big or one slice of a big one
   * (#2632): the caller lets each slice go before the next. */
  readonly allAlone: Connection['all']
  /** The first row, or `undefined`. */
  readonly get: (
    sql: string,
    ...params: SQLInputValue[]
  ) => Effect.Effect<Row | undefined, SqliteError>
  /** The result columns' names, in order, even when there is no row. */
  readonly columns: (
    sql: string,
  ) => Effect.Effect<ReadonlyArray<string>, SqliteError>
  /** One statement that returns no rows. */
  readonly run: (
    sql: string,
    ...params: SQLInputValue[]
  ) => Effect.Effect<RunResult, SqliteError>
  /** One statement run once per row, as Python's `executemany`. A row
   * source that throws is a defect, not a `SqliteError`. */
  readonly runMany: (
    sql: string,
    rows: Iterable<ReadonlyArray<SQLInputValue>>,
  ) => Effect.Effect<void, SqliteError>
  /** Several statements, no parameters. */
  readonly exec: (sql: string) => Effect.Effect<void, SqliteError>
  /** The first statement of a text someone typed (`consultar`), prepared
   * on its own; `undefined` when the text has none (blanks, comments, `;`). */
  readonly prepareTyped: (
    sql: string,
  ) => Effect.Effect<TypedStatement | undefined, SqliteError>
  /** A value computed from the Catálogo alone, kept for as long as the
   * database file is the same (#888), or until a title joins it (#5179). */
  readonly memo: Memo
  /** Classifications by show and absolute episode, empty when disabled. */
  readonly filler: Readonly<Record<string, string>>
  /** The works the IMDb lists twice and the entry each is shown as (#3377). */
  readonly releases: () => OtherReleases
  /** The names of a title that who asks reads (#4187). */
  readonly titleNames: Effect.Effect<TitleNames>
}

/** A statement someone typed, as Python's `sqlite3` sees it before running
 * it: SQLite prepares only the first statement of a text. */
export interface TypedStatement {
  /** The result columns' names, in order, a repeated name kept. */
  readonly columns: ReadonlyArray<string>
  /** The text after the first statement, which SQLite left unprepared. */
  readonly tail: string
  /** How many parameters it takes (`sqlite3_bind_parameter_count`). */
  readonly parameterCount: number
  /** Runs it with no parameter: every row, as an array in column order. */
  readonly rows: Effect.Effect<
    ReadonlyArray<ReadonlyArray<SQLOutputValue>>,
    SqliteError
  >
}

/** SQLite's authorizer callback: an action code (`constants.SQLITE_*` of
 * `node:sqlite`) and its arguments, answered with `SQLITE_OK`, `_DENY` or
 * `_IGNORE`. */
export type Authorizer = (
  action: number,
  arg1: string | null,
  arg2: string | null,
  database: string | null,
  trigger: string | null,
) => number

export interface ReadOptions {
  /** INTEGER columns as `bigint` (ids above 2^53, which otherwise throw). */
  readonly readBigInts?: boolean
  /** Checks every action of every statement prepared on the connection. */
  readonly authorizer?: Authorizer
  /** The use creates TEMP tables or views (`evaluate`'s cut): its reader
   * is not `query_only` and closes after it, so they go with it. */
  readonly temporary?: boolean
}

export interface WriteScopedOptions {
  /** The use may leave every row as it was, as one that deletes a Pessoa's
   * rows and puts the same ones back (#4543): SQLite then compares what it
   * wrote, and a write with no path that changed nothing invalidates nothing.
   * Only for a use that runs no DDL and writes only tables with a primary key,
   * the ones SQLite compares: `unchanged-writes.test.ts` checks that those of
   * the Fatos have one. */
  readonly mayChangeNothing?: boolean
}

/** How long a connection waits for another writer's lock, as Python's
 * `sqlite3.connect` default. */
const BUSY_TIMEOUT_MS = 5000

const fail = (cause: unknown): SqliteError =>
  new SqliteError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  })

/** `SQLITE_BUSY`: another process holds the lock. */
const SQLITE_BUSY = 5

/** How often, and how many times, a write asks for another process's lock:
 * 45 s, past the half minute the next version's start-up reload holds it
 * in a deploy. */
const LOCK_PAUSE_MS = 50
const LOCK_TRIES = 900

/** `BEGIN IMMEDIATE`, waiting for another process's lock between turns of
 * the event loop (#3168). SQLite's own wait holds the loop: while the next
 * version reloaded, each write of the live one froze every request for 5 s,
 * then failed. */
const beginWrite = (connection: Connection) =>
  Effect.andThen(
    connection.exec('PRAGMA busy_timeout = 0'),
    Effect.retry(connection.exec('BEGIN IMMEDIATE'), {
      schedule: Schedule.spaced(LOCK_PAUSE_MS),
      times: LOCK_TRIES,
      while: ({ cause }) =>
        cause instanceof Error &&
        'errcode' in cause &&
        cause.errcode === SQLITE_BUSY,
    }),
  ).pipe(
    Effect.ensuring(
      Effect.ignore(
        connection.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`),
      ),
    ),
  )

const attempt = <A>(f: () => A): Effect.Effect<A, SqliteError> =>
  Effect.try({ try: f, catch: fail })

/** Runs one statement once per row, stopping at the first failure. */
const runRows = (
  prepare: (sql: string) => StatementSync,
  sql: string,
  rows: Iterable<ReadonlyArray<SQLInputValue>>,
): Effect.Effect<void, SqliteError> =>
  Effect.suspend(() => {
    let statement: StatementSync
    try {
      statement = prepare(sql)
    } catch (error) {
      return Effect.fail(fail(error))
    }
    for (const row of rows)
      try {
        statement.run(...row)
      } catch (error) {
        return Effect.fail(fail(error))
      }
    return Effect.void
  })

const prepareTyped = (
  db: DatabaseSync,
  sql: string,
): Effect.Effect<TypedStatement | undefined, SqliteError> =>
  attempt(() => {
    let statement: StatementSync
    try {
      statement = db.prepare(sql)
    } catch (error) {
      // node:sqlite's own refusal of a text with no statement, where
      // SQLite gives no statement and no error.
      if (isNoStatement(error)) return undefined
      throw error
    }
    statement.setReturnArrays(true)
    const source = statement.sourceSQL
    return {
      columns: statement.columns().map((column) => column.name),
      tail: sql.slice(source.length),
      // Without parameters SQLite expands the text verbatim.
      parameterCount:
        statement.expandedSQL === source ? 0 : parameterCount(source),
      rows: attempt(
        () =>
          statement.all() as unknown as ReadonlyArray<
            ReadonlyArray<SQLOutputValue>
          >,
      ),
    }
  })

/** How many prepared statements a connection keeps. A pooled connection
 * lives as long as the process, and some SQL is built per call (an `IN`
 * with one `?` per id): the least recently used one goes. */
const MAX_STATEMENTS = 256

/** `use` with the names who asks reads: of the `NameReader`, else of the
 * request's Dono, else of its Conta's own Pessoa. The choices are asked for
 * only when a name needs them. */
const whoReads = <A>(
  use: (names: (choices: () => NameChoices) => TitleNames) => A,
): Effect.Effect<A> =>
  Effect.gen(function* () {
    const reader = yield* NameReader
    if (typeof reader === 'object' && reader !== null) return use(() => reader)
    const slug =
      reader ?? (yield* Owner) ?? ((yield* AccountAccess)?.self || null)
    return use((choices) =>
      slug === null
        ? DEFAULT_TITLE_NAMES
        : (choices().get(slug) ?? DEFAULT_TITLE_NAMES),
    )
  })

const makeConnection = (
  db: DatabaseSync,
  releases: ReadReleases,
  reader: Reader,
  choices: ReadChoices,
  memo: Memo = noMemo,
  filler: Connection['filler'] = {},
): Connection => {
  const statements = new Map<string, StatementSync>()
  const prepare = (sql: string): StatementSync => {
    let statement = statements.get(sql)
    if (statement === undefined) {
      statement = db.prepare(sql)
      if (statements.size >= MAX_STATEMENTS)
        statements.delete(statements.keys().next().value as string)
    } else statements.delete(sql)
    statements.set(sql, statement)
    return statement
  }
  const titleNames = whoReads((names) => names(() => choices(db)))
  /** Runs `step` with the names of who asks in the SQL functions. */
  const reading = <A>(step: () => A) =>
    whoReads((names) =>
      attempt(() => {
        reader.names = () => names(() => choices(db))
        return step()
      }),
    ).pipe(Effect.flatten)
  const all: Connection['all'] = (sql, ...params) =>
    reading(() => prepare(sql).all(...params))
  return {
    titleNames,
    all,
    allAlone: all,
    get: (sql, ...params) => reading(() => prepare(sql).get(...params)),
    columns: (sql) =>
      attempt(() =>
        prepare(sql)
          .columns()
          .map((column) => column.name),
      ),
    run: (sql, ...params) => reading(() => prepare(sql).run(...params)),
    runMany: (sql, rows) => runRows(prepare, sql, rows),
    exec: (sql) => attempt(() => db.exec(sql)),
    prepareTyped: (sql) => prepareTyped(db, sql),
    memo,
    filler,
    releases: () => releases(db),
  }
}

const isNoStatement = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  error.code === 'ERR_INVALID_ARG_VALUE'

/** SQLite's identifier characters (`IdChar`): ASCII letters, digits, `_`,
 * `$`, and anything past ASCII. */
const isIdChar = (c: string | undefined): boolean =>
  c !== undefined && (/[\w$]/.test(c) || c.charCodeAt(0) > 0x7f)

const skipPast = (sql: string, from: number, end: string): number => {
  const at = sql.indexOf(end, from)
  return at === -1 ? sql.length : at + end.length
}

/** `sqlite3_bind_parameter_count` of one statement SQLite already accepted,
 * which node:sqlite does not expose: the parser's numbering, from SQLite's
 * tokenizer. `?` takes the next number, `?NNN` the number NNN, and a name
 * (`:a`, `@a`, `$a`) the next number the first time it shows up. */
function parameterCount(
  sql: string,
  positional?: (start: number, end: number, slot: number) => void,
): number {
  let count = 0
  const names = new Set<string>()
  let i = 0
  while (i < sql.length) {
    const c = sql[i] as string
    if (c === "'" || c === '"' || c === '`') {
      // A quote ends the string unless doubled.
      let j = i + 1
      while (j < sql.length && !(sql[j] === c && sql[j + 1] !== c))
        j += sql[j] === c ? 2 : 1
      i = j + 1
    } else if (c === '[') i = skipPast(sql, i + 1, ']')
    else if (c === '-' && sql[i + 1] === '-') i = skipPast(sql, i + 2, '\n')
    else if (c === '/' && sql[i + 1] === '*') i = skipPast(sql, i + 2, '*/')
    else if (c === '?') {
      let j = i + 1
      while (j < sql.length && /[0-9]/.test(sql[j] as string)) j++
      const slot = j > i + 1 ? Number(sql.slice(i + 1, j)) : count + 1
      positional?.(i, j, slot)
      count = Math.max(count, slot)
      i = j
    } else if (c === ':' || c === '@' || c === '$' || c === '#') {
      let j = i + 1
      while (isIdChar(sql[j]) || (c === '$' && sql.startsWith('::', j)))
        j += sql.startsWith('::', j) ? 2 : 1
      // Tcl's `$a(index)`.
      if (c === '$' && j > i + 1 && sql[j] === '(') j = skipPast(sql, j, ')')
      const name = sql.slice(i, j)
      if (j > i + 1 && !names.has(name)) {
        names.add(name)
        count++
      }
      i = Math.max(j, i + 1)
    } else if (isIdChar(c)) {
      let j = i + 1
      while (isIdChar(sql[j])) j++
      i = j
    } else i++
  }
  return count
}

/** Move a SELECT's positional parameters after the preceding SELECTs
 * in a batch, preserving numbered references and skipping SQL literals. */
function offsetParameters(sql: string, offset: number) {
  if (!offset) return sql
  let prefix = ''
  let from = 0
  parameterCount(sql, (start, end, slot) => {
    prefix += sql.slice(from, start) + '?' + String(slot + offset)
    from = end
  })
  return prefix + sql.slice(from)
}

/** Opens a file with the functions of `functions.ts` (and the authorizer)
 * registered; SQLite creates it when missing and writable. */
const openFile = (
  path: string,
  readOnly: boolean,
  releases: ReadReleases,
  reader: Reader,
  options: ReadOptions = {},
): Effect.Effect<DatabaseSync, SqliteError> =>
  Effect.try({
    try: () => {
      const db = new DatabaseSync(path, {
        readOnly,
        timeout: BUSY_TIMEOUT_MS,
        readBigInts: options.readBigInts ?? false,
      })
      try {
        observer?.opened('filmes', db)
        for (const { name, fn } of SQL_FUNCTIONS)
          db.function(name, { deterministic: true }, fn)
        for (const [name, fn] of Object.entries(RELEASE_FUNCTIONS))
          db.function(name, { deterministic: true, varargs: true }, (id) =>
            id === null ? null : fn(releases(db), String(id)),
          )
        for (const [name, fn] of Object.entries(NAME_FUNCTIONS))
          db.function(name, { deterministic: true }, () => fn(reader.names()))
        if (options.authorizer) db.setAuthorizer(options.authorizer)
      } catch (error) {
        db.close()
        throw error
      }
      return db
    },
    catch: fail,
  })

/** Switches a database built in rollback mode to WAL; a no-op once it is.
 * Another connection reading at that moment makes the switch wait for the
 * busy timeout and then refuse: the write goes on, and a later one
 * switches. */
const toWal = (connection: Connection) =>
  Effect.andThen(
    Effect.ignore(connection.exec('PRAGMA journal_mode = WAL')),
    connection.exec('PRAGMA synchronous = NORMAL'),
  )

/** The schema version a rebuild stamped in the file; 0 when none did. */
const stampOf = (db: DatabaseSync): number =>
  Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0)

/** Closes a connection, rolling back a transaction a failed or interrupted
 * use left open. */
const close = (db: DatabaseSync) =>
  Effect.sync(() => {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
  })

/** A read-write connection to a file of one's own, outside `FILMES_BANCO`
 * and outside the write lock: the file a rebuild fills before it swaps it
 * in. SQLite creates the file when it is missing. No transaction is opened;
 * the use runs its own. */
export const withDatabaseFile = <A, E, R>(
  path: string,
  use: (connection: Connection) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqliteError, R> =>
  Effect.suspend(() => {
    const reader = newReader()
    return Effect.acquireUseRelease(
      openFile(path, false, RULE_ALONE, reader),
      (db) => use(makeConnection(db, RULE_ALONE, reader, NOBODY)),
      close,
    )
  })

/** Only the disposable file of a full rebuild can skip journaling. A
 * migration works on a copy of an existing WAL database (#1834). */
export const withRebuildFile = <A, E, R>(
  path: string,
  use: (connection: Connection) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | EngineError | SqliteError, R | Environment> =>
  Effect.flatMap(Effect.flatMap(Environment, provenReleases), (proven) => {
    // Nothing asks before the Catálogo is in: only the user data's steps do.
    const releases = readReleases(proven)
    const reader = newReader()
    return Effect.acquireUseRelease(
      openFile(path, false, releases, reader),
      (db) =>
        Effect.gen(function* () {
          // Defensive mode silently ignores journal_mode=OFF.
          yield* attempt(() => {
            db.enableDefensive(false)
            try {
              db.exec('PRAGMA journal_mode = OFF')
            } finally {
              db.enableDefensive(true)
            }
          })
          return yield* use(makeConnection(db, releases, reader, NOBODY))
        }),
      close,
    )
  })

/** The pairs `config/other_releases.toml` proves. */
const provenReleases = ({ readConfig }: Environment['Service']) =>
  Effect.map(
    readConfig('other_releases', OtherReleasesToml),
    ({ works }) => works,
  )

/** The works of the Catálogo served that the IMDb lists twice (#3377), for
 * what asks before it has a connection. */
export const otherReleases: Effect.Effect<
  OtherReleases,
  EngineError | SqliteError,
  Sqlite
> = Effect.suspend(() =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) => attempt(() => db.releases())),
  ),
)

/** The same inside a write, which has no connection before the first database. */
export const releasesIn = (db: Connection | null): OtherReleases =>
  db === null ? NO_RELEASES : db.releases()

/** The names of a title that who asks reads (#4187), for what has no
 * connection at hand. */
export const readerTitleNames: Effect.Effect<
  TitleNames,
  EngineError | SqliteError,
  Sqlite
> = Effect.suspend(() =>
  Effect.flatMap(Sqlite, (sqlite) => sqlite.read((db) => db.titleNames)),
)

/** How many idle read-only connections the pool keeps. More reads at once
 * open more; the extra ones close when they come back. */
const MAX_IDLE_READERS = 4

/** The page cache of each connection, in KiB (`cache_size` takes a
 * negative number as KiB): 32 MB, as `mmap_size` already maps the file. */
const CACHE_SIZE_KIB = 32 * 1024

/** The pragmas every connection to the derived database runs once, when it
 * opens. */
const tune = (db: DatabaseSync, mmapBytes: number, queryOnly: boolean) => {
  db.exec(`PRAGMA cache_size = -${CACHE_SIZE_KIB}`)
  db.exec('PRAGMA temp_store = MEMORY')
  db.exec(`PRAGMA mmap_size = ${mmapBytes}`)
  if (queryOnly) db.exec('PRAGMA query_only = ON')
}

/** What tells one file at a path from the file renamed over it; `undefined`
 * when nothing is there. */
const identityOf = (path: string): string | undefined => {
  const stat = statSync(path, { throwIfNoEntry: false, bigint: true })
  return stat === undefined
    ? undefined
    : `${path}\0${stat.dev}:${stat.ino}:${stat.birthtimeNs}`
}

/** What changes when the file at `path` or its `-wal` is written or
 * swapped; `undefined` when the file is not there. */
const changeStampOf = (path: string): string | undefined => {
  const identity = identityOf(path)
  if (identity === undefined) return undefined
  const stamps = [path, `${path}-wal`].map((at) => {
    const stat = statSync(at, { throwIfNoEntry: false, bigint: true })
    return stat === undefined ? '-' : `${stat.mtimeNs}:${stat.size}`
  })
  return `${identity}\0${stamps.join('\0')}`
}

/** A connection of the pool, with the file it opened. */
interface Pooled {
  readonly db: DatabaseSync
  readonly connection: Connection
  readonly file: string
}

const FillerToml = Schema.Struct({
  enabled: Schema.Boolean,
  shows: Schema.Record(Schema.String, Schema.String),
})

/** A connection just opened, with what reads its pairs. */
interface Opened {
  readonly filler: Connection['filler']
  readonly db: DatabaseSync
  readonly releases: ReadReleases
  readonly reader: Reader
}

/** Closes a connection now, rolling back a transaction a failed or
 * interrupted use left open. */
const closeNow = (db: DatabaseSync) => {
  if (!db.isOpen) return
  if (db.isTransaction) db.exec('ROLLBACK')
  db.close()
}

/** Which domain counters a cached read depends on (`ResultCache`). */
export interface CacheScope {
  /** Catalog-only when true and no other domain fields are set. */
  readonly catalog?: boolean
  /** Person slugs whose documents/rows are read. */
  readonly people?: ReadonlyArray<string>
  /** Person slugs whose data other than her own `people/<slug>` document is
   * read (imports, social): a caller that keys her document by its content
   * (#2632) is not invalidated by a write that changes only her playback. */
  readonly outsideDocument?: ReadonlyArray<string>
  /** Include the logged-in `Owner` slug in `people` when present. */
  readonly viewer?: boolean
  /** Session ids read, or `true` for all sessions. */
  readonly sessions?: true | ReadonlyArray<string>
  /** Social data (follows, diary, lists, reactions, watched marks). */
  readonly social?: boolean
  /** False when nothing of a Casa's documents nor of the notifications' runs
   * is read; any other scope is invalidated by a write to them. */
  readonly households?: false
  /** Fall back to every write. */
  readonly all?: boolean
}

/** Her episode history marks a show seen, as her document marks a film, and a show she left is not recommended to her. Her Notas of
 * a show's parts give the show one. */
const PERSON_HEADS = new Set([
  'people',
  'imports',
  'episodes',
  'show-states',
  'connected-services',
  'unmatched',
  'part-ratings',
])
/** A Casa's own document, its Coleção and the offers it last saw, which a new
 * Casa clears. */
const HOUSEHOLD_HEADS = new Set([
  'households',
  'household-collections',
  'household-offers',
  'notifications',
  'release-notices',
  'episode-notices',
])
const SOCIAL_HEADS = new Set([
  'diary',
  'lists',
  'favorites',
  'follows',
  'invites',
  'reactions',
  'comments',
  'social',
])

/** What a write to the document at `raw` changes, for the cache scopes. */
type Touched =
  /** Her data, all of it social too: in her own document, or outside it. */
  | {
      readonly kind: 'person'
      readonly slug: string
      readonly inDocument: boolean
    }
  | { readonly kind: 'session'; readonly id: string }
  /** Social data of nobody in particular. */
  | { readonly kind: 'social' }
  | { readonly kind: 'catalog' }
  | { readonly kind: 'household' }
  /** Anything else, which every scope reads. */
  | { readonly kind: 'other' }

const touchedBy = (raw: string): Touched => {
  const [head = '', second = ''] = raw.replace(/^\/+/u, '').split('/')
  const slug = second.replace(/\.(?:md|json|jsonl)$/u, '')
  if (PERSON_HEADS.has(head) && slug)
    return { kind: 'person', slug, inDocument: head === 'people' }
  if (head === 'sessions' && slug) return { kind: 'session', id: slug }
  if (SOCIAL_HEADS.has(head))
    return slug
      ? { kind: 'person', slug, inDocument: false }
      : { kind: 'social' }
  if (HOUSEHOLD_HEADS.has(head)) return { kind: 'household' }
  return { kind: head === CATALOG_FOLDER ? 'catalog' : 'other' }
}

/** Whether a write to the document at `path` changes what `scope` reads:
 * the rule of `versionFor`, for a write of another process (#3429). */
export const touchesScope = (scope: CacheScope, path: string): boolean => {
  const touched = touchedBy(path)
  if (scope.all || touched.kind === 'catalog' || touched.kind === 'other')
    return true
  if (touched.kind === 'household') return scope.households !== false
  if (scope.social) return true
  if (touched.kind === 'session')
    return (
      scope.sessions === true || scope.sessions?.includes(touched.id) === true
    )
  if (touched.kind === 'social') return false
  return (
    scope.people?.includes(touched.slug) === true ||
    (!touched.inDocument &&
      scope.outsideDocument?.includes(touched.slug) === true)
  )
}

/** The part of a cache scope for `keys`: each one's version, in a stable
 * order; empty without keys. */
const scopedVersions = (
  tag: string,
  keys: ReadonlyArray<string> | undefined,
  versions: ReadonlyMap<string, number>,
): string => {
  if (keys === undefined || keys.length === 0) return ''
  const parts = [...new Set(keys)]
    .sort()
    .map((key) => `${key}=${versions.get(key) ?? 0}`)
  return `:${tag}[${parts.join(',')}]`
}

/** The part of a version for the names who asks reads (#4187): two readers
 * who chose differently never share a kept result. */
const namesPart = (names: TitleNames): string =>
  isDefaultNames(names) ? '' : `:n[${names.main},${names.second}]`

export class Sqlite extends Context.Service<
  Sqlite,
  {
    readonly read: <A, E, R>(
      use: (connection: Connection) => Effect.Effect<A, E, R>,
      options?: ReadOptions,
    ) => Effect.Effect<A, E | EngineError | SqliteError, R>
    /** An isolated import writer. Closing its scope rolls back even a successful preview. */
    readonly preview: Effect.Effect<
      Connection,
      EngineError | SqliteError,
      Scope.Scope
    >
    readonly write: <A, E, R>(
      use: (connection: Connection) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | EngineError | SqliteError, R>
    /** Like `write`, but invalidates only the cache scopes touched by
     * `paths()` instead of flushing every user's `ResultCache` entries. No
     * path says nothing of what it wrote, so it invalidates them all. */
    readonly writeScoped: <A, E, R>(
      paths: () => Iterable<string>,
      use: (connection: Connection) => Effect.Effect<A, E, R>,
      options?: WriteScopedOptions,
    ) => Effect.Effect<A, E | EngineError | SqliteError, R>
    /** Runs `effect` holding the write lock, with no connection: a write
     * to filmes-dados when there is no database file to sync. */
    readonly exclusive: <A, E, R>(
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, R>
    /** Like `exclusive`, invalidating only the cache scopes touched by
     * `paths()`. */
    readonly exclusiveScoped: <A, E, R>(
      paths: () => Iterable<string>,
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, R>
    /** Runs `effect` holding the write lock with every connection to the
     * database closed, so it can put another file in its place (`rebuild`).
     * Reads lent before go on with the old file and close when done. */
    readonly replace: <A, E, R>(
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, R>
    /** What `Connection.memo` keeps for as long as the file is the same, for
     * another engine on the same file (`fill`). */
    readonly lasting: Effect.Effect<KeptValues>
    /** Keeps in `Connection.memo` the values another engine computed. Until
     * they come, whoever asks for one of `names` waits. */
    readonly fill: <E, R>(
      names: ReadonlyArray<string>,
      values: Effect.Effect<KeptValues, E, R>,
    ) => Effect.Effect<void, E, R>
    /** What a read sees now: another value after any write of this
     * process (`write`, `exclusive`, `replace`) or another file or write
     * at the path. `missing_database` when the file is not there. */
    readonly version: Effect.Effect<string, EngineError | SqliteError>
    /** Scoped version stamp for `ResultCache` entries that depend only on
     * specific domains (catalog, person slugs, sessions, social). */
    readonly versionFor: (
      scope: CacheScope,
    ) => Effect.Effect<string, EngineError | SqliteError>
  }
>()('@filmes/engine/sqlite/Sqlite') {
  static readonly layer: Layer.Layer<Sqlite, never, Environment> = Layer.effect(
    Sqlite,
    Effect.gen(function* () {
      const environment = yield* Environment
      const writeLock = yield* Semaphore.make(1)
      const mmapBytes = environment.sqliteMmapBytes
      // The memo of what the Catálogo alone gives, by the file (#888).
      const {
        memoFor,
        lasting,
        fill,
        forget: forgetCatalog,
        generation,
      } = catalogMemo()
      // The same for the works the IMDb lists twice (#3377).
      let readPairs: ReadReleases | undefined
      const releasesOf = Effect.suspend(() =>
        readPairs === undefined
          ? Effect.map(
              provenReleases(environment),
              (proven) =>
                (readPairs = readReleases(
                  proven,
                  () => `${current ?? ''}\0${generation()}`,
                )),
            )
          : Effect.succeed(readPairs),
      )

      // The file the pool's connections opened, the idle readers and the
      // writer. `undefined` until the first lend, and again after `replace`.
      let current: string | undefined
      let idle: Pooled[] = []
      let writer: Pooled | undefined
      // The writer a `write` holds: a new file found by a read meanwhile
      // leaves it to that `write` to close.
      let writing: Pooled | undefined
      // Scoped version counters for `ResultCache`.
      let catalogVersion = 0
      let globalVersion = 0
      let anyWriteVersion = 0
      let socialVersion = 0
      let sessionsVersion = 0
      let householdsVersion = 0
      const personVersions = new Map<string, number>()
      const otherVersions = new Map<string, number>()
      const sessionVersions = new Map<string, number>()
      // The names each Pessoa chose, read again after a write that may have
      // changed one, of this process or of another. A connection that opens
      // reads them, so no statement of a request waits for them.
      let choicesVersion = 0
      let choices: { version: number; of: NameChoices } | undefined
      let choicesStamp: string | undefined
      const choicesOf: ReadChoices = (db) => {
        if (choices?.version !== choicesVersion)
          choices = { version: choicesVersion, of: readNameChoices(db) }
        return choices.of
      }
      const forgetChoices = () => {
        choicesVersion += 1
      }
      /** Forgets them when another process wrote to the file. */
      const checkChoices = (path: string) => {
        const stamp = changeStampOf(path)
        if (stamp === choicesStamp) return
        if (stamp !== lastOwnStamp) forgetChoices()
        choicesStamp = stamp
      }

      let lastIdentity: string | undefined
      let lastOwnStamp: string | undefined

      const bumpMap = (map: Map<string, number>, key: string) => {
        map.set(key, (map.get(key) ?? 0) + 1)
      }

      const bumpPath = (raw: string) => {
        const touched = touchedBy(raw)
        if (touched.kind === 'person') {
          if (touched.inDocument) forgetChoices()
          bumpMap(personVersions, touched.slug)
          if (!touched.inDocument) bumpMap(otherVersions, touched.slug)
          socialVersion += 1
        } else if (touched.kind === 'session') {
          bumpMap(sessionVersions, touched.id)
          sessionsVersion += 1
          socialVersion += 1
        } else if (touched.kind === 'social') {
          socialVersion += 1
        } else if (touched.kind === 'household') {
          householdsVersion += 1
        } else {
          globalVersion += 1
          forgetChoices()
          if (touched.kind === 'catalog') {
            catalogVersion += 1
            forgetCatalog()
          }
        }
      }

      const bumpForPaths = (paths: Iterable<string>) => {
        anyWriteVersion += 1
        let sawAny = false
        for (const raw of paths) {
          sawAny = true
          bumpPath(raw)
        }
        if (!sawAny) {
          globalVersion += 1
          forgetChoices()
        }
      }

      /** `use`, and whether it left every row of the database as it was. */
      const compared = <A, E, R>(
        { db, connection }: Pooled,
        use: (connection: Connection) => Effect.Effect<A, E, R>,
        same: () => void,
      ) =>
        Effect.acquireUseRelease(
          attempt(() => db.createSession()),
          (session) =>
            Effect.tap(use(connection), () =>
              attempt(() => {
                if (session.changeset().length === 0) same()
              }),
            ),
          (session) => Effect.sync(() => session.close()),
        )

      const recordOwnStamp = (path: string) => {
        const identity = identityOf(path)
        const stamp = changeStampOf(path)
        if (identity !== undefined) lastIdentity = identity
        if (stamp !== undefined) lastOwnStamp = stamp
      }

      const syncExternalStamp = (path: string): boolean => {
        const identity = identityOf(path)
        const stamp = changeStampOf(path)
        if (identity === undefined || stamp === undefined) return false
        if (lastIdentity !== undefined && identity !== lastIdentity) {
          catalogVersion += 1
          globalVersion += 1
          forgetChoices()
        } else if (lastOwnStamp !== undefined && stamp !== lastOwnStamp) {
          globalVersion += 1
          // A write syncs before it stamps the file as its own: the choices
          // of the other process would wait behind that stamp.
          forgetChoices()
        }
        lastIdentity = identity
        lastOwnStamp = stamp
        return true
      }

      const bumpingGlobal = <A, E, R>(
        effect: Effect.Effect<A, E, R>,
        bumpCatalog = false,
      ) =>
        Effect.ensuring(
          Effect.andThen(
            Effect.sync(() => {
              anyWriteVersion += 1
              globalVersion += 1
              if (bumpCatalog) catalogVersion += 1
            }),
            effect,
          ),
          Effect.sync(() => {
            anyWriteVersion += 1
            globalVersion += 1
            forgetChoices()
            if (bumpCatalog) catalogVersion += 1
          }),
        )

      const formatScope = (scope: CacheScope): string => {
        let out = `c${catalogVersion}:g${globalVersion}`
        if (scope.all) out += `:a${anyWriteVersion}`
        if (scope.households !== false) out += `:h${householdsVersion}`
        if (scope.social) out += `:so${socialVersion}`
        if (scope.sessions === true) out += `:ss${sessionsVersion}`
        else if (Array.isArray(scope.sessions))
          out += scopedVersions('s', scope.sessions, sessionVersions)
        out += scopedVersions('p', scope.people, personVersions)
        out += scopedVersions('o', scope.outsideDocument, otherVersions)
        return out
      }

      const closeAll = () => {
        current = undefined
        const connections = [...idle]
        if (writer !== undefined && writer !== writing) connections.push(writer)
        idle = []
        writer = undefined
        for (const { db } of connections) closeNow(db)
      }
      yield* Effect.addFinalizer(() => Effect.sync(closeAll))

      /** The path and file identity a lend opens; a file that is not the
       * one the pool opened closes the pool's connections first. */
      const file = Effect.flatMap(
        environment.path('database'),
        (path): Effect.Effect<{ path: string; file: string }, EngineError> =>
          Effect.suspend(() => {
            const found = identityOf(path)
            if (found === undefined) return Effect.fail(missingDatabase(path))
            if (found !== current) {
              closeAll()
              current = found
            }
            return Effect.succeed({ path, file: found })
          }),
      )

      /** Opens the database at `path`, checks its stamp and tunes it. */
      const openChecked = (
        path: string,
        readOnly: boolean,
        options: ReadOptions = {},
      ): Effect.Effect<Opened, EngineError | SqliteError> => {
        const { authorizer, temporary, ...rest } = options
        return Effect.gen(function* () {
          const releases = yield* releasesOf
          const guide = yield* environment.readConfig(
            'anime_filler',
            FillerToml,
          )
          const reader = newReader()
          const db = yield* openFile(path, readOnly, releases, reader, rest)
          return yield* Effect.gen(function* () {
            // The stamp is read before the authorizer, which may deny a
            // PRAGMA (`consultar`'s).
            const stamp = yield* attempt(() => stampOf(db))
            if (stamp !== SCHEMA_VERSION) return yield* outdatedDatabase(path)
            yield* attempt(() =>
              tune(db, mmapBytes, readOnly && temporary !== true),
            )
            yield* attempt(() => choicesOf(db))
            choicesStamp = changeStampOf(path)
            if (authorizer) yield* attempt(() => db.setAuthorizer(authorizer))
            return {
              db,
              releases,
              reader,
              filler: guide.enabled ? guide.shows : {},
            }
          }).pipe(Effect.tapError(() => close(db)))
        })
      }

      const pooled = (
        { db, releases, reader, filler }: Opened,
        at: string,
      ): Pooled => ({
        db,
        connection: makeConnection(
          db,
          releases,
          reader,
          choicesOf,
          memoFor(at, () => releases(db)),
          filler,
        ),
        file: at,
      })

      const lendReader = Effect.flatMap(file, ({ path, file: at }) => {
        checkChoices(path)
        const reader = idle.pop()
        return reader === undefined
          ? Effect.map(openChecked(path, true), (opened) => pooled(opened, at))
          : Effect.succeed(reader)
      })

      const returnReader = (reader: Pooled) =>
        Effect.sync(() => {
          if (
            reader.file !== current ||
            idle.length >= MAX_IDLE_READERS ||
            !reader.db.isOpen
          )
            closeNow(reader.db)
          else {
            if (reader.db.isTransaction) reader.db.exec('ROLLBACK')
            idle.push(reader)
          }
        })

      const lendWriter = Effect.flatMap(file, ({ path, file: at }) => {
        if (writer !== undefined) return Effect.succeed(writer)
        return Effect.flatMap(openChecked(path, false), (file) => {
          const opened = pooled(file, at)
          return toWal(opened.connection).pipe(
            Effect.as(opened),
            Effect.tap((ready) =>
              Effect.sync(() => {
                writer = ready
              }),
            ),
          )
        })
      })

      const runWrite = <A, E, R>(
        use: (lent: Pooled) => Effect.Effect<A, E, R>,
        onDone?: (path: string) => void,
      ) =>
        Effect.flatMap(environment.path('database'), (path) =>
          Effect.acquireUseRelease(
            Effect.tap(lendWriter, (lent) =>
              Effect.sync(() => {
                writing = lent
              }),
            ),
            (lent) =>
              beginWrite(lent.connection).pipe(
                // Another process's write not seen yet: this one's stamp
                // would hide it.
                Effect.andThen(Effect.sync(() => void syncExternalStamp(path))),
                Effect.andThen(() => use(lent)),
                Effect.tap(() => lent.connection.exec('COMMIT')),
              ),
            // A failed or interrupted use leaves the transaction open.
            (lent) =>
              Effect.sync(() => {
                writing = undefined
                if (lent !== writer) closeNow(lent.db)
                else if (lent.db.isTransaction) lent.db.exec('ROLLBACK')
                recordOwnStamp(path)
                onDone?.(path)
              }),
          ),
        )

      const versionFor = (
        scope: CacheScope,
      ): Effect.Effect<string, EngineError | SqliteError> =>
        Effect.flatMap(environment.path('database'), (path) =>
          Effect.acquireUseRelease(
            lendReader,
            ({ connection }) =>
              Effect.flatMap(connection.titleNames, (names) =>
                syncExternalStamp(path)
                  ? Effect.succeed(formatScope(scope) + namesPart(names))
                  : Effect.fail(missingDatabase(path)),
              ),
            returnReader,
          ),
        )

      return Sqlite.of({
        lasting: Effect.sync(lasting),
        fill,
        read: (use, options) =>
          options === undefined
            ? Effect.acquireUseRelease(
                lendReader,
                (reader) => use(reader.connection),
                returnReader,
              )
            : // A reader with its own options (`consultar`'s authorizer,
              // `evaluate`'s TEMP tables) is opened for this use alone.
              Effect.acquireUseRelease(
                Effect.flatMap(file, ({ path }) =>
                  openChecked(path, true, options),
                ),
                ({ db, releases, reader, filler }) =>
                  use(
                    makeConnection(
                      db,
                      releases,
                      reader,
                      choicesOf,
                      noMemo,
                      filler,
                    ),
                  ),
                ({ db }) => close(db),
              ),
        preview: Effect.gen(function* () {
          yield* Effect.acquireRelease(
            writeLock.take(1),
            () => writeLock.release(1),
            { interruptible: true },
          )
          const { path } = yield* file
          const { db, releases, reader, filler } = yield* Effect.acquireRelease(
            openChecked(path, false),
            (opened) => close(opened.db),
          )
          // Never share a memo computed from uncommitted titles with a reader.
          const connection = makeConnection(
            db,
            releases,
            reader,
            choicesOf,
            noMemo,
            filler,
          )
          yield* beginWrite(connection)
          return connection
        }),
        write: (use) =>
          writeLock.withPermits(1)(
            bumpingGlobal(runWrite(({ connection }) => use(connection))),
          ),
        writeScoped: (paths, use, options) =>
          writeLock.withPermits(1)(
            Effect.suspend(() => {
              let same = false
              return runWrite(
                (lent) =>
                  options?.mayChangeNothing === true
                    ? compared(lent, use, () => (same = true))
                    : use(lent.connection),
                () => {
                  const touched = [...paths()]
                  if (touched.length > 0 || !same) bumpForPaths(touched)
                },
              )
            }),
          ),
        exclusive: (effect) => writeLock.withPermits(1)(bumpingGlobal(effect)),
        exclusiveScoped: (paths, effect) =>
          writeLock.withPermits(1)(
            Effect.ensuring(
              effect,
              Effect.sync(() => {
                bumpForPaths(paths())
              }),
            ),
          ),
        replace: (effect) =>
          writeLock.withPermits(1)(
            bumpingGlobal(Effect.andThen(Effect.sync(closeAll), effect), true),
          ),
        // Stamped with a reader lent, which has opened the file: the
        // first connection to a file in WAL creates its `-wal`.
        version: versionFor({ all: true }),
        versionFor,
      })
    }),
  )
}

/** Whether this code can read the database: it is there and a rebuild of
 * this schema made it. The app's `/saude` and the deploy's probe ask it
 * (#258). */
export const checkDatabase: Effect.Effect<
  { readonly database: 'ok' },
  EngineError | SqliteError,
  Sqlite
> = Effect.gen(function* () {
  const sqlite = yield* Sqlite
  yield* sqlite.read((db) => db.get('SELECT 1'))
  return { database: 'ok' } as const
})

// Independent reads in one Effect.all can share a statement. UNION ALL keeps each ordered subquery separate. Pad to
// the widest row rather than encoding values as JSON (notably, preserve SQLite numbers and nulls).

interface Select extends Request.Request<readonly Row[], SqliteError> {
  readonly sql: string
  readonly params: readonly SQLInputValue[]
}
const select = Request.of<Select>()

const execute = (db: Connection, entries: readonly Request.Entry<Select>[]) =>
  Effect.gen(function* () {
    const columns = yield* Effect.forEach(entries, (e) =>
      db.columns(e.request.sql),
    )
    const width = Math.max(...columns.map((c) => c.length))
    const params: SQLInputValue[] = []
    const parts = entries.map(({ request }, i) => {
      const sql = offsetParameters(request.sql, params.length)
      params.push(...request.params)
      const padding = ', NULL'.repeat(width - columns[i]!.length)
      return `SELECT ${i}, q.*${padding} FROM (
${sql}
) q`
    })
    // Fixed aliases keep duplicate column names and padding from collapsing
    // when node:sqlite builds the row object.
    const fields = Array.from({ length: width }, (_, i) => 'c' + String(i))
    const sql = `WITH batch(batch_index,${fields.join(',')}) AS (${parts.join(' UNION ALL ')}) SELECT * FROM batch`
    const groups = entries.map((): Row[] => [])
    for (const row of yield* db.all(sql, ...params)) {
      const i = Number(row['batch_index'])
      const result: Record<string, Row[string]> = {}
      for (const [j, name] of columns[i]!.entries())
        result[name] = row[fields[j]!]!
      groups[i]!.push(result)
    }
    entries.forEach((e, i) => e.completeUnsafe(Exit.succeed(groups[i]!)))
  })

/** For a single read-only operation, over a single connection. */
export function batchReads(db: Connection): Connection {
  const resolver = RequestResolver.make<Select>((entries) => {
    const [first] = entries
    if (entries.length === 1)
      return Effect.map(
        db.all(first.request.sql, ...first.request.params),
        (rows) => first.completeUnsafe(Exit.succeed(rows)),
      )
    return execute(db, entries)
  })
  // Reuse identical reads without copying a candidate list into a cache key.
  const cached = new Map<
    string,
    Array<{
      params: readonly SQLInputValue[]
      read: Effect.Effect<readonly Row[], SqliteError>
    }>
  >()
  const all: Connection['all'] = (sql, ...params) =>
    Effect.gen(function* () {
      const reads = cached.get(sql) ?? []
      const hit = reads.find(
        (entry) =>
          entry.params.length === params.length &&
          entry.params.every((p, i) => p === params[i]),
      )
      if (hit) return yield* hit.read
      const read = yield* Effect.cached(
        Effect.request(select({ sql, params }), resolver),
      )
      reads.push({ params, read })
      cached.set(sql, reads)
      return yield* read
    })
  return {
    ...db,
    all,
    get: (sql, ...params) => Effect.map(all(sql, ...params), (rows) => rows[0]),
  }
}
