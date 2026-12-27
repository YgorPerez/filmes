import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { Context, Effect, Layer } from 'effect'
import { Environment, type EngineError } from '../runtime/EngineError.ts'
import { SqliteError } from '../sqlite/Sqlite.ts'
import { addDays } from '../compat/days.ts'

// The on-demand sources' answers, with an expiry, in a SQLite file of their own (`filmes/sob_demanda/cache.py`). It
// lives outside the derived database: `reconstruir` and the blue/green swap replace that file, and must not drop
// what took API calls to gather. The file is `FILMES_CACHE` or, without it, `<database stem>-cache.sqlite` beside
// the database.
//
// Same table, same keys and same dates as the Python engine's, so a cache it filled still reads. One connection per
// process, opened on first use, in WAL mode with a busy timeout: the server's requests share it, and another
// process (a script, a second app instance) may write the same file.

// The Python's text, comments included: SQLite keeps it in `sqlite_master`.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS respostas (
    fonte     TEXT NOT NULL,
    chave     TEXT NOT NULL,
    corpo     TEXT NOT NULL,                -- JSON da resposta, como veio
    obtido_em TEXT NOT NULL,                -- AAAA-MM-DD
    expira_em TEXT NOT NULL,                -- vale enquanto hoje < expira_em
    PRIMARY KEY (fonte, chave)
)
`

/** How long a write waits for another process's lock. */
const BUSY_TIMEOUT_MS = 5000

/** Max entries kept in the in-process LRU mirror of `respostas`. */
const MAX_MEMORY_ENTRIES = 4096

interface MemoryEntry extends CachedAnswer {
  readonly expiresOn: string
}

/** One answer as the cache keeps it. */
export interface CachedAnswer {
  /** The JSON the source answered, as it came (a "not found" included). */
  readonly body: unknown
  /** `YYYY-MM-DD`: the day it was fetched. */
  readonly fetchedOn: string
}

type CacheError = EngineError | SqliteError

const fail = (cause: unknown): SqliteError =>
  new SqliteError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  })

/** Opens the file (and creates it) in WAL mode, with the table. */
const openFile = (path: string): DatabaseSync => {
  mkdirSync(dirname(path), { recursive: true })
  const opened = new DatabaseSync(path, {
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    opened.exec('PRAGMA journal_mode = WAL')
    opened.exec(SCHEMA)
  } catch (error) {
    opened.close()
    throw error
  }
  return opened
}

/** The read statement of each open file, prepared once: a ranking reads the
 * cache for many films, and the evaluation's grid ranks thousands of times. */
const readStatements = new WeakMap<DatabaseSync, StatementSync>()

const readAnswer = (
  opened: DatabaseSync,
  source: string,
  key: string,
  today: string,
): MemoryEntry | undefined => {
  let statement = readStatements.get(opened)
  if (statement === undefined) {
    statement = opened.prepare(
      'SELECT corpo, obtido_em, expira_em FROM respostas WHERE fonte = ? AND chave = ? AND expira_em > ?',
    )
    readStatements.set(opened, statement)
  }
  const row = statement.get(source, key, today)
  return row === undefined
    ? undefined
    : {
        body: JSON.parse(String(row['corpo'])),
        fetchedOn: String(row['obtido_em']),
        expiresOn: String(row['expira_em']),
      }
}

const readManyStatements = new WeakMap<DatabaseSync, StatementSync>()

const readManyAnswers = (
  opened: DatabaseSync,
  source: string,
  keys: readonly string[],
  today: string,
): Map<string, MemoryEntry> => {
  const found = new Map<string, MemoryEntry>()
  if (keys.length === 0) return found
  let statement = readManyStatements.get(opened)
  if (statement === undefined) {
    statement = opened.prepare(
      'SELECT chave, corpo, obtido_em, expira_em FROM respostas WHERE fonte = ? AND expira_em > ? AND chave IN (SELECT value FROM json_each(?))',
    )
    readManyStatements.set(opened, statement)
  }
  for (const row of statement.all(source, today, JSON.stringify(keys))) {
    found.set(String(row['chave']), {
      body: JSON.parse(String(row['corpo'])),
      fetchedOn: String(row['obtido_em']),
      expiresOn: String(row['expira_em']),
    })
  }
  return found
}

const writeAnswer = (
  opened: DatabaseSync,
  answer: { source: string; key: string; body: unknown; today: string },
  validityDays: number,
): MemoryEntry => {
  const { source, key, body, today } = answer
  const expiresOn = addDays(today, validityDays)
  opened
    .prepare(
      'INSERT OR REPLACE INTO respostas (fonte, chave, corpo, obtido_em, expira_em) VALUES (?, ?, ?, ?, ?)',
    )
    .run(source, key, JSON.stringify(body), today, expiresOn)
  return { body, fetchedOn: today, expiresOn }
}

const makeMemoryLru = () => {
  const map = new Map<string, MemoryEntry>()
  const k = (source: string, key: string) => `${source}\0${key}`
  return {
    get(source: string, key: string, today: string): CachedAnswer | undefined {
      const full = k(source, key)
      const entry = map.get(full)
      if (entry === undefined) return undefined
      if (!(today < entry.expiresOn)) {
        map.delete(full)
        return undefined
      }
      map.delete(full)
      map.set(full, entry)
      return { body: entry.body, fetchedOn: entry.fetchedOn }
    },
    set(source: string, key: string, entry: MemoryEntry) {
      const full = k(source, key)
      map.delete(full)
      map.set(full, entry)
      if (map.size > MAX_MEMORY_ENTRIES) {
        const oldest = map.keys().next().value
        if (oldest !== undefined) map.delete(oldest)
      }
    },
  }
}

/** `read` over a connection that may not be there. */
const readFrom =
  (
    connection: Effect.Effect<DatabaseSync | undefined, CacheError>,
    memory: ReturnType<typeof makeMemoryLru>,
  ) =>
  (source: string, key: string, today: string) => {
    const hit = memory.get(source, key, today)
    if (hit !== undefined) return Effect.succeed(hit)
    return Effect.flatMap(connection, (opened) =>
      opened === undefined
        ? Effect.undefined
        : Effect.try({
            try: () => {
              const entry = readAnswer(opened, source, key, today)
              if (entry !== undefined) memory.set(source, key, entry)
              return entry === undefined
                ? undefined
                : { body: entry.body, fetchedOn: entry.fetchedOn }
            },
            catch: fail,
          }),
    )
  }

/** `readMany` over a connection that may not be there. */
const readManyFrom =
  (
    connection: Effect.Effect<DatabaseSync | undefined, CacheError>,
    memory: ReturnType<typeof makeMemoryLru>,
  ) =>
  (source: string, keys: ReadonlyArray<string>, today: string) =>
    Effect.suspend(() => {
      const result = new Map<string, CachedAnswer>()
      const missing: string[] = []
      for (const key of keys) {
        const hit = memory.get(source, key, today)
        if (hit !== undefined) result.set(key, hit)
        else missing.push(key)
      }
      if (missing.length === 0) return Effect.succeed(result)
      return Effect.flatMap(connection, (opened) =>
        opened === undefined
          ? Effect.succeed(result)
          : Effect.try({
              try: () => {
                for (const [key, entry] of readManyAnswers(
                  opened,
                  source,
                  missing,
                  today,
                )) {
                  memory.set(source, key, entry)
                  result.set(key, {
                    body: entry.body,
                    fetchedOn: entry.fetchedOn,
                  })
                }
                return result
              },
              catch: fail,
            }),
      )
    })

type Indexer<A> = (entries: Iterable<readonly [string, unknown]>) => A
function* freshEntries(db: DatabaseSync, source: string, today: string) {
  const query = db.prepare(
    'SELECT chave, corpo FROM respostas WHERE fonte = ? AND expira_em > ?',
  )
  for (const row of query.iterate(source, today)) {
    yield [
      String(row['chave']),
      JSON.parse(String(row['corpo'])) as unknown,
    ] as const
  }
}

export class SourceCache extends Context.Service<
  SourceCache,
  {
    /** Compact catalogue indexes, invalidated when the source changes. */
    readonly index: <A>(
      source: string,
      today: string,
      build: Indexer<A>,
    ) => Effect.Effect<A, CacheError>
    /** Names from fresh AniList responses, without asking the source. */
    readonly aniListNames: (
      today: string,
    ) => Effect.Effect<ReadonlyArray<string>, CacheError>
    /** The answer of `source` for `key` that is still valid `today`. */
    readonly read: (
      source: string,
      key: string,
      today: string,
    ) => Effect.Effect<CachedAnswer | undefined, CacheError>
    /** The answers of `source` for `keys` that are still valid `today`,
     * fetched in one batched query (after checking the in-memory LRU). */
    readonly readMany: (
      source: string,
      keys: ReadonlyArray<string>,
      today: string,
    ) => Effect.Effect<ReadonlyMap<string, CachedAnswer>, CacheError>
    /** `read`, without creating the file when there is none (the import
     * queue only looks at what an earlier import fetched). */
    readonly peek: (
      source: string,
      key: string,
      today: string,
    ) => Effect.Effect<CachedAnswer | undefined, CacheError>
    /** Keeps `body`, valid while today is before `today + validityDays`. */
    readonly write: (
      source: string,
      key: string,
      body: unknown,
      today: string,
      validityDays: number,
    ) => Effect.Effect<CachedAnswer, CacheError>
  }
>()('@filmes/engine/sources/SourceCache') {
  static readonly layer: Layer.Layer<SourceCache, never, Environment> =
    Layer.effect(
      SourceCache,
      Effect.gen(function* () {
        const environment = yield* Environment
        const memory = makeMemoryLru()
        let db: DatabaseSync | undefined
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            db?.close()
            db = undefined
          }),
        )

        /** The connection, opened (and the file created) on first use. */
        const open: Effect.Effect<DatabaseSync, CacheError> = Effect.suspend(
          () =>
            db !== undefined
              ? Effect.succeed(db)
              : Effect.flatMap(environment.path('cache'), (path) =>
                  Effect.try({
                    try: () => {
                      db = openFile(path)
                      return db
                    },
                    catch: fail,
                  }),
                ),
        )

        /** The connection when the file is there; never creates it. */
        const openExisting: Effect.Effect<
          DatabaseSync | undefined,
          CacheError
        > = Effect.suspend(() =>
          db !== undefined
            ? Effect.succeed(db)
            : Effect.flatMap(environment.path('cache'), (path) =>
                existsSync(path) ? open : Effect.undefined,
              ),
        )

        // A search runs on every keystroke. Rebuild this small vocabulary
        // only after another answer or at midnight.
        let names: { day: string; values: string[] } | undefined
        const indexes = new Map<
          string,
          { day: string; build: Indexer<unknown>; index: unknown }
        >()
        let cleaned: string | undefined
        return SourceCache.of({
          index: <A>(source: string, today: string, build: Indexer<A>) =>
            Effect.flatMap(openExisting, (opened) =>
              Effect.try({
                try: () => {
                  if (!opened) return build([])
                  const cached = indexes.get(source)
                  if (cached?.day === today && cached.build === build)
                    return cached.index as A
                  const index = build(freshEntries(opened, source, today))
                  indexes.set(source, { day: today, build, index })
                  return index
                },
                catch: fail,
              }),
            ),
          aniListNames: (today) =>
            Effect.flatMap(openExisting, (opened) =>
              Effect.try({
                try: () => {
                  if (!opened) return []
                  if (names?.day === today) return names.values
                  const rows = opened
                    .prepare(
                      `SELECT DISTINCT json_extract(t.value, '$.name') AS name
                 FROM respostas r, json_each(r.corpo, '$.tags') t
                 WHERE r.fonte = 'anilist' AND r.expira_em > ?`,
                    )
                    .all(today)
                  const values = rows.map((row) => String(row['name']))
                  names = { day: today, values }
                  return values
                },
                catch: fail,
              }),
            ),
          read: readFrom(open, memory),
          readMany: readManyFrom(openExisting, memory),
          peek: readFrom(openExisting, memory),
          write: (source, key, body, today, validityDays) =>
            Effect.flatMap(open, (opened) =>
              Effect.try({
                try: () => {
                  indexes.delete(source)
                  if (source === 'anilist') {
                    names = undefined
                    if (cleaned !== today) {
                      opened
                        .prepare(
                          "DELETE FROM respostas WHERE fonte = 'anilist' AND expira_em <= ?",
                        )
                        .run(today)
                      cleaned = today
                    }
                  }
                  const entry = writeAnswer(
                    opened,
                    { source, key, body, today },
                    validityDays,
                  )
                  memory.set(source, key, entry)
                  return { body: entry.body, fetchedOn: entry.fetchedOn }
                },
                catch: fail,
              }),
            ),
        })
      }),
    )
}
