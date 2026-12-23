import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Effect, Layer } from 'effect'
import { sleepWithoutHolding } from '../data/transfer.ts'
import { Environment, Today } from '../runtime/EngineError.ts'
import { migrate } from '../sqlite/migrate.ts'
import { SqliteError } from '../sqlite/Sqlite.ts'

// The failure reports' own database (`FILMES_REPORTS_DB`; ADR 0010, "Failure reports"). It is not in users.sqlite
// because that file is copied every night and exported to filmes-dados, and 30 days here means 30 days. Each use
// deletes what expired before it reads or writes, and so does the process once an hour, so nothing outlives its
// time on a quiet server. `secure_delete` zeroes the bytes.

/** How many days a report is kept, the day it failed included. */
const KEPT_DAYS = 30

/** Append a migration; never edit an applied one. During a deploy the image
 * of before still writes here, so a migration only adds, and a new column
 * takes null. A report's number is never used again. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    at TEXT NOT NULL,
    account TEXT,
    report TEXT NOT NULL
  ) STRICT;
  CREATE INDEX reports_day ON reports (day);
  CREATE INDEX reports_account ON reports (account);
  `,
  // The Falhas (#2927): no personal data, so they outlive their reports.
  `
  CREATE TABLE failures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    signature TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL,
    fixed_in TEXT,
    count INTEGER NOT NULL,
    first_version TEXT,
    last_version TEXT,
    first_on TEXT NOT NULL,
    last_on TEXT NOT NULL
  ) STRICT;
  CREATE INDEX failures_first_on ON failures (first_on);
  ALTER TABLE reports ADD COLUMN failure INTEGER;
  CREATE INDEX reports_failure ON reports (failure);
  `,
  // The request the server and the page both report (#2929).
  `CREATE INDEX reports_request ON reports (report ->> 'request')`,
  // The image of a report sent with "Relatar problema" (#2928), apart so that a list of reports reads none. It goes
  // with its report, whoever deletes it: SQLite's foreign keys are on in every connection of Node.
  `
  CREATE TABLE images (
    id INTEGER PRIMARY KEY REFERENCES reports (id) ON DELETE CASCADE,
    image BLOB NOT NULL
  ) STRICT;
  `,
  // Why a Falha waits or could not be repeated (#2933): words of a fixed list.
  'ALTER TABLE failures ADD COLUMN lacking TEXT',
  // Whether the server itself or a Conta ever reported it (#2923).
  'ALTER TABLE failures ADD COLUMN vouched INTEGER NOT NULL DEFAULT 0',
  // The last day the admins were told of it; null while its last news was told to nobody.
  `
  ALTER TABLE failures ADD COLUMN told_on TEXT;
  UPDATE failures SET told_on = first_on;
  `,
  // Every request the server failed, also the ones that only counted: the page's report of each finds its Falha.
  `
  CREATE TABLE requests (
    request TEXT PRIMARY KEY,
    failure INTEGER NOT NULL,
    day TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX requests_day ON requests (day);
  `,
]

const open = (path: string) => {
  const db = new DatabaseSync(path, { timeout: 5000 })
  try {
    db.exec('PRAGMA secure_delete = ON; PRAGMA synchronous = NORMAL')
    migrate(db, 'reports.sqlite', MIGRATIONS)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

/** A report's `day` is the one it failed on, also for one that waited on the
 * device. */
const expire = (db: DatabaseSync, today: string) => {
  for (const table of ['reports', 'requests'])
    db.prepare(`DELETE FROM ${table} WHERE day <= date(?, ?)`).run(
      today,
      `-${KEPT_DAYS} days`,
    )
}

/** `run` on the reports kept today and the Falhas, in one write transaction,
 * and `after` once it is committed. All synchronous. */
export const withReports = <A>(
  today: string,
  run: (db: DatabaseSync) => A,
  after?: (db: DatabaseSync) => void,
) =>
  Effect.gen(function* () {
    const { usersPool, path } = yield* Environment
    const file = yield* path('reports')
    return yield* Effect.try({
      try: () => {
        const db = usersPool.take(file, open)
        try {
          db.exec('BEGIN IMMEDIATE')
          expire(db, today)
          const done = run(db)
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

const HOUR_MS = 3_600_000

/** Deletes what expired as the process starts and every hour after. Creates
 * no file where there is none. */
export const reportExpiryLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const { paths } = yield* Environment
    const today = yield* Today
    const sweep = Effect.gen(function* () {
      if (paths.reports === undefined || !existsSync(paths.reports)) return
      yield* withReports(yield* today.date, () => undefined)
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.logError('failure reports: could not delete expired', cause),
      ),
    )
    yield* Effect.forkScoped(
      Effect.forever(Effect.andThen(sweep, sleepWithoutHolding(HOUR_MS))),
    )
  }),
)
