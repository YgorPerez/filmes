import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { DateTime, Effect, Layer } from 'effect'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { Environment, Today, type PathName } from '../runtime/EngineError.ts'
import { migrate } from './migrate.ts'
import { SqliteError } from './Sqlite.ts'

// A database of its own whose rows live 30 days, out of the backup and the export (ADR 0010): the failure reports, and
// the speed of the site's pages and of the films' starts. Each use deletes what expired before it reads or writes, and so does the process once
// an hour. `secure_delete` zeroes the bytes, and the hourly one empties the log of them.

/** How many days a row is kept, its own day included. */
const KEPT_DAYS = 30

const HOUR_MS = 3_600_000

export function expiringFile({
  path: name,
  what,
  migrations,
  registerFunctions,
  tables,
  sooner = {},
  utcTables = [],
}: {
  readonly path: PathName
  /** What it holds, for the log. */
  readonly what: string
  readonly migrations: readonly string[]
  readonly registerFunctions?: (db: DatabaseSync) => void
  /** The ones that expire, by their `day`. */
  readonly tables: readonly string[]
  /** Tables whose occurrence day rolls over at UTC midnight. */
  readonly utcTables?: readonly string[]
  /** The ones that live less than the rest, and for how many days. */
  readonly sooner?: Readonly<Record<string, number>>
}) {
  const open = (path: string) => {
    const db = new DatabaseSync(path, { timeout: 5000 })
    try {
      db.exec('PRAGMA secure_delete = ON; PRAGMA synchronous = NORMAL')
      registerFunctions?.(db)
      migrate(db, `${name}.sqlite`, migrations)
    } catch (error) {
      db.close()
      throw error
    }
    return db
  }

  const expire = (db: DatabaseSync, today: string, utc: string) => {
    for (const table of tables)
      db.prepare(`DELETE FROM ${table} WHERE day <= date(?, ?)`).run(
        utcTables.includes(table) ? utc : today,
        `-${sooner[table] ?? KEPT_DAYS} days`,
      )
  }

  /** `run` on what is kept today, in one write transaction, and `after` once
   * it is committed. All synchronous. */
  const use = <A>(
    today: string,
    run: (db: DatabaseSync, utc: string) => A,
    after?: (db: DatabaseSync) => void,
  ) =>
    Effect.gen(function* () {
      const { usersPool, path, fixedToday } = yield* Environment
      const utc = utcTables.length
        ? (fixedToday ?? DateTime.formatIsoDate(yield* DateTime.now))
        : today
      const file = yield* path(name)
      return yield* Effect.try({
        try: () => {
          const db = usersPool.take(file, open)
          try {
            db.exec('BEGIN IMMEDIATE')
            expire(db, today, utc)
            const done = run(db, utc)
            db.exec('COMMIT')
            after?.(db)
            return done
          } catch (error) {
            if (db.isTransaction) db.exec('ROLLBACK')
            throw error
          } finally {
            usersPool.release(db)
          }
        },
        catch: (cause) =>
          new SqliteError({
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      })
    })

  /** The log keeps the bytes of a deleted row until it is written over, whoever
   * deleted it. SQLite refuses this inside a transaction. */
  const emptyLog = (db: DatabaseSync) => {
    const said = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
    if (said?.['busy']) throw new Error('the log is in use')
  }

  /** Deletes what expired as the process starts and every hour after.
   * Creates no file where there is none. */
  const expiryLayer = Layer.effectDiscard(
    Effect.gen(function* () {
      const { paths } = yield* Environment
      const today = yield* Today
      const file = paths[name]
      const sweep = Effect.gen(function* () {
        if (file === undefined || !existsSync(file)) return
        yield* use(yield* today.date, () => undefined, emptyLog)
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logError(`${what}: could not delete expired`, cause),
        ),
      )
      yield* Effect.forkScoped(
        Effect.forever(Effect.andThen(sweep, sleepWithoutHolding(HOUR_MS))),
      )
    }),
  )

  return { use, expiryLayer }
}
