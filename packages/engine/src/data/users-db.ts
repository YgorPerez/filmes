// users.sqlite, opened and migrated (#465): the sqlite store's documents
// and, whichever store is on, the accounts (#497). Every open applies the
// migrations of `users-schema/` the file lacks; its version is
// `PRAGMA user_version`.

import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import type { DatabasePool } from '../sqlite/pool.ts'
import { observer } from '../sqlite/observer.ts'
import { SqliteError } from '../sqlite/Sqlite.ts'
import { USERS_MIGRATIONS } from './users-schema/index.ts'

/** How long a connection waits for another process's write lock. */
const BUSY_TIMEOUT_MS = 5000

const checksum = (sql: string) =>
  createHash('sha256').update(sql).digest('base64url')

/** Applies the migrations the file lacks, in one write transaction. All
 * synchronous: no other fiber runs between its BEGIN and its COMMIT. */
const migrate = (db: DatabaseSync): void => {
  db.exec('PRAGMA journal_mode = WAL')
  const version = Number(
    db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0,
  )
  if (version >= USERS_MIGRATIONS.length) return
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL) STRICT',
    )
    for (const [index, sql] of USERS_MIGRATIONS.entries()) {
      const number = index + 1
      const applied = db
        .prepare('SELECT checksum FROM schema_migrations WHERE version = ?')
        .get(number)
      if (applied && applied['checksum'] !== checksum(sql))
        throw new Error(
          `users.sqlite: migration ${number} changed after being applied`,
        )
      if (!applied) {
        db.exec(sql)
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(
          number,
          checksum(sql),
        )
      }
    }
    db.exec(`PRAGMA user_version = ${USERS_MIGRATIONS.length}`)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export const sqliteError = (cause: unknown) =>
  new SqliteError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  })

export const openUsers = (pool: DatabasePool, path: string) =>
  Effect.try({
    try: () =>
      pool.take(path, (file) => {
        const db = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS })
        try {
          observer?.opened('users', db)
          // A deleted row's bytes are zeroed, not left in a free page (#606).
          db.exec(
            'PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY; PRAGMA synchronous = NORMAL',
          )
          migrate(db)
        } catch (error) {
          db.close()
          throw error
        }
        return db
      }),
    catch: sqliteError,
  })

/** Return a lease only after rolling back any abandoned transaction. */
export const releaseUsers = (pool: DatabasePool) => (db: DatabaseSync) =>
  Effect.sync(() => pool.release(db))
