import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

// The migrations of a file the engine keeps across deploys: users.sqlite and the failure reports' database. Both
// images open it during a deploy, so a migration only adds. An applied one never changes: its checksum is kept.

const checksum = (sql: string) =>
  createHash('sha256').update(sql).digest('base64url')

/** Applies the migrations the file `name` lacks, in one write transaction;
 * its version is `PRAGMA user_version`. All synchronous: no other fiber runs
 * between its BEGIN and its COMMIT. */
export const migrate = (
  db: DatabaseSync,
  name: string,
  migrations: readonly string[],
): void => {
  db.exec('PRAGMA journal_mode = WAL')
  const version = Number(
    db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0,
  )
  if (version >= migrations.length) return
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL) STRICT',
    )
    for (const [index, sql] of migrations.entries()) {
      const number = index + 1
      const applied = db
        .prepare('SELECT checksum FROM schema_migrations WHERE version = ?')
        .get(number)
      if (applied && applied['checksum'] !== checksum(sql))
        throw new Error(
          `${name}: migration ${number} changed after being applied`,
        )
      if (!applied) {
        db.exec(sql)
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(
          number,
          checksum(sql),
        )
      }
    }
    db.exec(`PRAGMA user_version = ${migrations.length}`)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
