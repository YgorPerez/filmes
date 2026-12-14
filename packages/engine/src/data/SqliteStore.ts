// The sqlite store (#465, `FILMES_DATA_STORE=sqlite`): the documents of
// filmes-dados as rows of users.sqlite (`FILMES_USERS_DB`), the exact text
// or bytes the git store would write at each path, so the codecs and
// `rebuild` read them as they are and the export is a plain dump.
//
// users.sqlite is in WAL mode: a read borrows its own connection and never
// waits for a writer. A transaction holds `Sqlite`'s write lock (one write
// at a time per process, so `BEGIN IMMEDIATE` never waits on this process),
// opens users.sqlite inside `BEGIN IMMEDIATE` and hands it to the use: its
// `write`, `remove`, `read` and `list` go through that connection and see
// what it wrote. When the use succeeds, one row in `changes` (who, what for,
// which paths; the audit trail that replaces `git log`) and the users COMMIT,
// then the derived database's. A crash between the two COMMITs leaves the
// derived database behind, and the start-up reload (`reload.ts`), which
// reads through this store, heals it. A use that fails rolls both back.
//
// A `write` or `remove` outside a transaction is one of its own, by the
// engine. No write commits to git: the nightly export takes the documents to
// filmes-dados in one commit (#480, `nightly.ts`), and the push queue
// (`push.ts`) is that clone's, as under the git store.
//
// The schema is `users-schema/`, migrated on every open (`users-db.ts`).

import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Clock, Context, Effect, Layer } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { DataStore, ENGINE_AUTHOR, type WriteOptions } from './DataStore.ts'
import { documentPath } from './folder.ts'
import { makePusher } from './push.ts'
import { releaseUsers, openUsers, sqliteError } from './users-db.ts'

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const encoder = new TextEncoder()

/** The transaction a fiber is in: its connection and the paths it
 * changed. */
interface Transaction {
  readonly db: DatabaseSync
  readonly paths: Set<string>
}

const CurrentTransaction = Context.Reference<Transaction | null>(
  '@filmes/engine/data/SqliteStore/CurrentTransaction',
  { defaultValue: () => null },
)

const makeSqliteStore = Effect.gen(function* () {
  const env = yield* Environment
  const sqlite = yield* Sqlite
  const usersPath = env.path('users')
  const pusher = yield* makePusher(env)

  /** A connection of one's own for one use. */
  const withUsers = <A, E>(use: (db: DatabaseSync) => Effect.Effect<A, E>) =>
    Effect.acquireUseRelease(
      Effect.flatMap(usersPath, (path) => openUsers(env.usersPool, path)),
      use,
      releaseUsers(env.usersPool),
    )

  /** The transaction's connection, or one of its own. A SQLite failure
   * here is a defect: the shape gives reads only `EngineError`. */
  const reading = <A>(use: (db: DatabaseSync) => A) =>
    Effect.flatMap(CurrentTransaction, (tx) =>
      tx === null
        ? withUsers((db) => Effect.sync(() => use(db))).pipe(
            Effect.catchTag('SqliteError', Effect.die),
          )
        : Effect.sync(() => use(tx.db)),
    )

  const now = Effect.map(Clock.currentTimeMillis, (millis) =>
    new Date(millis).toISOString(),
  )

  /** Runs `use` with users.sqlite inside `BEGIN IMMEDIATE`, then records
   * it in `changes` and commits. The caller holds the write lock. */
  const committed = <A, E, R>(
    options: WriteOptions,
    use: Effect.Effect<A, E, R>,
    paths: Set<string> = new Set(),
  ) =>
    Effect.acquireUseRelease(
      Effect.flatMap(usersPath, (path) => openUsers(env.usersPool, path)),
      (db) =>
        Effect.gen(function* () {
          yield* Effect.try({
            try: () => db.exec('BEGIN IMMEDIATE'),
            catch: sqliteError,
          })
          const tx: Transaction = { db, paths }
          const result = yield* Effect.provideService(
            use,
            CurrentTransaction,
            tx,
          )
          const at = yield* now
          yield* Effect.try({
            try: () => {
              if (tx.paths.size > 0)
                db.prepare(
                  'INSERT INTO changes (at, author_name, author_email, message, paths) VALUES (?, ?, ?, ?, ?)',
                ).run(
                  at,
                  options.author.name,
                  options.author.email,
                  options.message,
                  JSON.stringify([...tx.paths].sort()),
                )
              db.exec('COMMIT')
            },
            catch: sqliteError,
          })
          return result
        }),
      releaseUsers(env.usersPool),
    )

  /** A change: in the current transaction, or in one of its own. */
  const changing = (
    path: string,
    message: string,
    change: (db: DatabaseSync, path: string, at: string) => boolean,
  ): Effect.Effect<void, EngineError> =>
    Effect.gen(function* () {
      const clean = yield* documentPath(path)
      if (clean === '')
        return yield* engineError(
          'invalid_usage',
          `caminho de documento vazio: '${path}'`,
        )
      const at = yield* now
      const tx = yield* CurrentTransaction
      if (tx !== null) {
        if (change(tx.db, clean, at)) tx.paths.add(clean)
        return
      }
      const paths = new Set<string>()
      yield* sqlite
        .exclusiveScoped(
          () => paths,
          committed(
            { author: ENGINE_AUTHOR, message: `${message} ${clean}` },
            Effect.flatMap(CurrentTransaction, (own) =>
              Effect.sync(() => {
                if (own !== null && change(own.db, clean, at))
                  own.paths.add(clean)
              }),
            ),
            paths,
          ),
        )
        .pipe(Effect.catchTag('SqliteError', Effect.die))
    })

  const readBytes = (path: string) =>
    Effect.flatMap(documentPath(path), (clean) =>
      reading((db): Uint8Array | null => {
        const row = db
          .prepare('SELECT body FROM documents WHERE path = ?')
          .get(clean)
        return row === undefined ? null : (row['body'] as Uint8Array)
      }),
    )

  return DataStore.of({
    locate: (path) =>
      Effect.gen(function* () {
        const clean = yield* documentPath(path)
        const users = yield* usersPath
        return clean === '' ? users : clean
      }),
    ready: Effect.asVoid(usersPath),
    markdown: (folders) =>
      reading((db) => {
        const ranges = folders.map(() => '(path > ? AND path < ?)').join(' OR ')
        const rows = db
          .prepare(
            `SELECT path, body FROM documents WHERE (${ranges}) AND (path GLOB '*.md' OR path GLOB '*.deleted') ORDER BY path`,
          )
          .all(...folders.flatMap((folder) => [folder + '/', folder + '0']))
        return new Map(
          rows.map((row) => [
            String(row['path']),
            utf8.decode(row['body'] as Uint8Array),
          ]),
        )
      }),
    readBytes,
    read: (path) =>
      Effect.map(readBytes(path), (bytes) =>
        bytes === null ? null : utf8.decode(bytes),
      ),
    list: (prefix) =>
      Effect.flatMap(documentPath(prefix), (clean) =>
        reading((db) =>
          (clean === ''
            ? db.prepare('SELECT path FROM documents ORDER BY path').all()
            : db
                .prepare(
                  'SELECT path FROM documents WHERE path > ? AND path < ? ORDER BY path',
                )
                // "0" follows "/": every path under the folder, and no other.
                .all(`${clean}/`, `${clean}0`)
          ).map((row) => String(row['path'])),
        ),
      ),
    write: (path, content) =>
      changing(path, 'write', (db, clean, at) => {
        const body =
          typeof content === 'string' ? encoder.encode(content) : content
        db.prepare(
          'INSERT INTO documents (path, body, updated_at) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at',
        ).run(clean, body, at)
        return true
      }),
    remove: (path) =>
      changing(
        path,
        'remove',
        (db, clean) =>
          Number(
            db.prepare('DELETE FROM documents WHERE path = ?').run(clean)
              .changes,
          ) > 0,
      ),
    transaction: (options, use) => {
      const paths = new Set<string>()
      return sqlite.writeScoped(
        () => paths,
        (db) => committed(options, use(db), paths),
      )
    },
    transactionFiles: (options, use) =>
      Effect.gen(function* () {
        const paths = new Set<string>()
        const database = yield* env.path('database')
        if (yield* Effect.sync(() => existsSync(database)))
          return yield* sqlite.writeScoped(
            () => paths,
            (db) => committed(options, use(db), paths),
          )
        return yield* sqlite.exclusiveScoped(
          () => paths,
          committed(options, use(null), paths),
        )
      }),
    push: pusher.push,
    status: pusher.status,
    alertStatus: pusher.alertStatus,
  })
})

/** The documents in users.sqlite, committed with the derived database. */
export const sqliteDataStore: Layer.Layer<
  DataStore,
  never,
  Environment | Sqlite
> = Layer.effect(DataStore, makeSqliteStore)
