import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { Context, Effect, Layer } from 'effect'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { Environment, Today, type EngineError } from '../runtime/EngineError.ts'
import { SqliteError } from '../sqlite/Sqlite.ts'
import { field } from './json.ts'
import { addDays } from '../compat/days.ts'
import {
  enter,
  inWrite,
  LEDGER_SCHEMA,
  makeSweep,
  markUsed,
} from './cache-ledger.ts'

// The on-demand sources' answers, with an expiry, in a SQLite file of their own (`filmes/sob_demanda/cache.py`). It
// lives outside the derived database: `reconstruir` and the blue/green swap replace that file, and must not drop
// what took API calls to gather. The file is `FILMES_CACHE` or, without it, `<database stem>-cache.sqlite` beside
// the database.
//
// Same table, same keys and same dates as the Python engine's, so a cache it filled still reads. One connection per
// process, opened on first use, in WAL mode with a busy timeout: the server's requests share it, and another
// process (a script, a second app instance) may write the same file.
//
// The live server keeps the file under `[source_cache] max_mb` (#5525): it deletes the TMDB answers that expired and,
// past the cap, the ones that went longest without being read (`cache-ledger.ts`).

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

/** The primary code of the errors of a lock another connection holds. */
const SQLITE_BUSY = 5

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

/** `run`, or `busy` when another connection is writing: what can be done
 * later must not hold the thread for `BUSY_TIMEOUT_MS`. */
const withoutWaiting = <A>(opened: DatabaseSync, run: () => A, busy: A): A => {
  opened.exec('PRAGMA busy_timeout = 0')
  try {
    return run()
  } catch (error) {
    const code = field(error, 'errcode')
    if (typeof code === 'number' && (code & 0xff) === SQLITE_BUSY) return busy
    throw error
  } finally {
    opened.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
  }
}

/** Opens the file (and creates it) in WAL mode, with the table. */
const openFile = (path: string): DatabaseSync => {
  mkdirSync(dirname(path), { recursive: true })
  const opened = new DatabaseSync(path, {
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    // A power cut may lose the last answers, never the file.
    opened.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL')
    opened.exec(SCHEMA)
    opened.exec(LEDGER_SCHEMA)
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
  const text = JSON.stringify(body)
  const write = () =>
    opened
      .prepare(
        'INSERT OR REPLACE INTO respostas (fonte, chave, corpo, obtido_em, expira_em) VALUES (?, ?, ?, ?, ?)',
      )
      .run(source, key, text, today, expiresOn)
  if (source === 'tmdb')
    inWrite(opened, () => {
      write()
      enter(opened, key, today, expiresOn)
    })
  else write()
  return { body, fetchedOn: today, expiresOn }
}

/** Most keys remembered as marked, or waiting for it: past it the day's
 * marks start over, which only writes some again. */
const MAX_MARKS = 50_000
/** Answers marked in one batch. */
const MARKED = 500

/** The TMDB answers read since the last marks, each once a day. */
const makeUses = () => {
  let day = ''
  const marked = new Set<string>()
  const waiting = new Set<string>()
  return {
    note: (source: string, key: string) => {
      if (source !== 'tmdb' || marked.has(key)) return
      if (waiting.size < MAX_MARKS) waiting.add(key)
    },
    /** Gives a batch of what waits to `mark`, and keeps it waiting when that
     * fails; true when more waits. */
    flush: (today: string, mark: (keys: readonly string[]) => void) => {
      if (day !== today || marked.size > MAX_MARKS) marked.clear()
      day = today
      const batch = [...waiting].slice(0, MARKED)
      if (batch.length > 0) mark(batch)
      for (const key of batch) {
        marked.add(key)
        waiting.delete(key)
      }
      return waiting.size > 0
    },
  }
}

const makeMemoryLru = (note: (source: string, key: string) => void) => {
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
      note(source, key)
      return { body: entry.body, fetchedOn: entry.fetchedOn }
    },
    /** Keeps an answer read from the file or just written. */
    set(source: string, key: string, entry: MemoryEntry) {
      note(source, key)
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
    // The last archive to report a moved broadcast wins, including same-day writes.
    'SELECT chave, corpo FROM respostas WHERE fonte = ? AND expira_em > ?' +
      (source === 'simkl-calendar' ? ' ORDER BY obtido_em, rowid' : ''),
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
    /** Successful schedule writes in this engine, for cached completion reads. */
    readonly airingRevision: () => number
    /** Compact catalogue indexes, invalidated when the source changes. */
    readonly index: <A>(
      source: string,
      today: string,
      build: Indexer<A>,
    ) => Effect.Effect<A, CacheError>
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
    /** Marks one small batch of the TMDB answers read since the last call, so
     * that `sweep` deletes them after the others: true when more wait. */
    readonly markUses: (today: string) => Effect.Effect<boolean, CacheError>
    /** One small batch of what keeps the TMDB answers under
     * `[source_cache] max_mb` and deletes the expired: true when there may
     * be more. Never creates the file. */
    readonly sweep: (today: string) => Effect.Effect<boolean, CacheError>
  }
>()('@filmes/engine/sources/SourceCache') {
  static readonly layer: Layer.Layer<SourceCache, never, Environment> =
    Layer.effect(
      SourceCache,
      Effect.gen(function* () {
        const environment = yield* Environment
        const uses = makeUses()
        const memory = makeMemoryLru(uses.note)
        const maxBytes = environment.weights.source_cache.max_mb * 1024 ** 2
        let sweep: ReturnType<typeof makeSweep> | undefined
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
        const indexes = new Map<
          string,
          { day: string; build: Indexer<unknown>; index: unknown }
        >()
        const markUses = (opened: DatabaseSync, today: string) =>
          withoutWaiting(
            opened,
            () => uses.flush(today, (keys) => markUsed(opened, keys, today)),
            true,
          )
        let cleaned: string | undefined
        let revision = 0
        return SourceCache.of({
          airingRevision: () => revision,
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
          read: readFrom(open, memory),
          readMany: readManyFrom(openExisting, memory),
          peek: readFrom(openExisting, memory),
          write: (source, key, body, today, validityDays) =>
            Effect.flatMap(open, (opened) =>
              Effect.try({
                try: () => {
                  indexes.delete(source)
                  if (source === 'anilist') {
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
                  if (
                    source === 'simkl-calendar' ||
                    (source === 'tmdb' && key.startsWith('temporadas-tv-'))
                  )
                    revision++
                  memory.set(source, key, entry)
                  return { body: entry.body, fetchedOn: entry.fetchedOn }
                },
                catch: fail,
              }),
            ),
          markUses: (today) =>
            Effect.flatMap(openExisting, (opened) =>
              Effect.try({
                try: () => opened !== undefined && markUses(opened, today),
                catch: fail,
              }),
            ),
          sweep: (today) =>
            Effect.flatMap(openExisting, (opened) =>
              Effect.try({
                try: () => {
                  if (!opened) return false
                  markUses(opened, today)
                  const batch = (sweep ??= makeSweep(opened, maxBytes))
                  return withoutWaiting(opened, () => batch(today), true)
                },
                catch: fail,
              }),
            ),
        })
      }),
    )
}

/** Between two looks at the cache, the first after the start's own work. */
const SWEEP_EVERY_MS = 60_000
/** Between two batches: the app's one thread, on the VPS's one vCPU, serves
 * what came meanwhile. */
const BATCH_PAUSE_MS = 250
/** As the engine closes: the pause, and how long the marks may take. */
const LAST_MARKS_PAUSE_MS = 20
const LAST_MARKS_MS = 2000

/** Keeps the cache of the live server under its cap, forever: with the backup
 * folder, which a script never sets. The `catalog:update` lives off a cache
 * larger than the cap, and must keep it. A second engine of the process
 * (`sweeps` false) only marks what it read. Each writes its last marks as it
 * closes: the thread that computes a home ends in seconds, and what homes read
 * must not look unread. */
export const sourceCacheLayer = (sweeps: boolean) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const { paths } = yield* Environment
      if (paths.backups === undefined) return
      const cache = yield* SourceCache
      const { date } = yield* Today
      const turn = Effect.gen(function* () {
        yield* sleepWithoutHolding(SWEEP_EVERY_MS)
        while (yield* cache.markUses(yield* date))
          yield* sleepWithoutHolding(BATCH_PAUSE_MS)
        while (sweeps && (yield* cache.sweep(yield* date)))
          yield* sleepWithoutHolding(BATCH_PAUSE_MS)
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logError('source cache: the sweep stopped a minute', cause),
        ),
      )
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          while (yield* cache.markUses(yield* date))
            yield* Effect.sleep(LAST_MARKS_PAUSE_MS)
        }).pipe(
          Effect.timeoutOption(LAST_MARKS_MS),
          Effect.catchCause((cause) =>
            Effect.logError('source cache: the last marks were lost', cause),
          ),
        ),
      )
      yield* Effect.forkScoped(Effect.forever(turn))
    }),
  )
