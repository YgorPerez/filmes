// The nightly backup of users.sqlite (#480, ADR 0010), once a night at
// 04:00 in São Paulo, in the app's own process:
//
// 1. `VACUUM INTO` a copy `users-<date>.sqlite` in the backup folder
//    (`FILMES_BACKUPS`), keeping the 7 newest and, before them, the newest
//    copy of each of 4 weeks (from Monday). Other files there stay.
// 2. `exportData` into the clone of filmes-dados (`FILMES_DADOS`), and one
//    commit "nightly export <date>" by `filmes`, its body one line per
//    `changes` row since the last nightly commit (author name and message,
//    never the e-mail), and a `Last-Change: <id>` trailer that says where
//    the next one starts. An export that changes nothing makes no commit.
// 3. The push, with the deploy key, by the store's push queue (`push.ts`):
//    a failure is retried in the background and shows in the admin banner
//    like any other.
//
// The changes are read before the export, so a write between the two goes
// to git tonight and is listed tomorrow: a message may come a night late,
// never lost. The schedule runs only with the sqlite store and a backup
// folder (`nightlyLayer`); `nightlyBackup` runs it once.

import {
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { Clock, DateTime, Duration, Effect, Layer } from 'effect'
import { engineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { TIME_ZONE, Today } from '../runtime/Today.ts'
import { commit, DataStore, ENGINE_AUTHOR } from './DataStore.ts'
import { exportData, type DataExported } from './export.ts'
import { git, runGit } from './git.ts'
import { sqliteStoreOnly } from './import.ts'
import { repoOf, type PushStatus } from './push.ts'
import { closeUsers, openUsers } from './users-db.ts'

/** The hour of the night the job runs, in São Paulo. */
const NIGHTLY_HOUR = 4

const DAILY_COPIES = 7
const WEEKLY_COPIES = 4

/** A copy's file name, and the date in it. */
const COPY = /^users-(\d{4}-\d{2}-\d{2})\.sqlite$/

const TRAILER = 'Last-Change'

export interface NightlyBackup {
  /** The night's date (`Today`). */
  readonly date: string
  /** Tonight's copy of users.sqlite. */
  readonly backup: string
  /** The older copies the rotation removed, by file name. */
  readonly removed: ReadonlyArray<string>
  readonly export: DataExported
  /** How many `changes` rows the commit lists; 0 without a commit. */
  readonly changes: number
  /** The commit made tonight, or null when the export changed nothing. */
  readonly commit: string | null
  /** The push queue after tonight's attempt. */
  readonly push: PushStatus
}

/** Milliseconds from `now` to the next 04:00 in São Paulo (at 04:00 sharp,
 * the next day's). */
export const nightlyDelay = (now: number): number => {
  const here = DateTime.makeZonedUnsafe(now, { timeZone: TIME_ZONE })
  let next = DateTime.setParts(here, {
    hour: NIGHTLY_HOUR,
    minute: 0,
    second: 0,
    millisecond: 0,
  })
  if (DateTime.toEpochMillis(next) <= now)
    next = DateTime.add(next, { days: 1 })
  return DateTime.toEpochMillis(next) - now
}

/** The Monday of a `YYYY-MM-DD` date's week. */
const weekOf = (date: string): string => {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

/** The copies the rotation removes: all but the 7 newest and, older than
 * them, the newest of each of 4 weeks. */
const stale = (names: readonly string[]): string[] => {
  const copies = names
    .filter((name) => COPY.test(name))
    .sort()
    .reverse()
  const weeks = new Set<string>()
  return copies.slice(DAILY_COPIES).filter((name) => {
    const week = weekOf(COPY.exec(name)![1]!)
    if (weeks.has(week) || weeks.size === WEEKLY_COPIES) return true
    weeks.add(week)
    return false
  })
}

/** `VACUUM INTO` tonight's copy (replacing one of the same day), then the
 * rotation. */
const backUp = (usersPath: string, folder: string, date: string) =>
  Effect.gen(function* () {
    const target = join(folder, `users-${date}.sqlite`)
    const part = `${target}.part`
    yield* Effect.sync(() => {
      mkdirSync(folder, { recursive: true })
      rmSync(part, { force: true })
    })
    yield* Effect.acquireUseRelease(
      openUsers(usersPath),
      (db) => Effect.sync(() => db.prepare('VACUUM INTO ?').run(part)),
      closeUsers,
    )
    return yield* Effect.sync(() => {
      renameSync(part, target)
      const removed = stale(readdirSync(folder))
      for (const name of removed) rmSync(join(folder, name))
      return { backup: target, removed }
    })
  })

/** The `changes` id the last nightly commit got to; 0 before the first. */
const lastExported = (root: string) =>
  Effect.map(
    runGit(root, [
      'log',
      '-1',
      `--grep=^${TRAILER}: [0-9]`,
      `--format=%(trailers:key=${TRAILER},valueonly)`,
    ]),
    (result) => (result.code === 0 ? Number(result.stdout.trim()) || 0 : 0),
  )

interface ChangeLine {
  readonly id: number
  readonly author: string
  readonly message: string
}

const changesAfter = (usersPath: string, id: number) =>
  Effect.acquireUseRelease(
    openUsers(usersPath),
    (db) =>
      Effect.sync(() =>
        db
          .prepare(
            'SELECT id, author_name, message FROM changes WHERE id > ? ORDER BY id',
          )
          .all(id)
          .map((row): ChangeLine => ({
            id: Number(row['id']),
            author: String(row['author_name']),
            message: String(row['message']),
          })),
      ),
    closeUsers,
  )

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const commitMessage = (
  date: string,
  lines: readonly ChangeLine[],
  last: number,
) =>
  [
    `nightly export ${date}`,
    ...(lines.length === 0
      ? []
      : [
          '',
          ...lines.map((l) => `- ${oneLine(l.author)}: ${oneLine(l.message)}`),
        ]),
    '',
    `${TRAILER}: ${last}`,
  ].join('\n')

/** The clone of filmes-dados, which must be the top of its own
 * repository. */
const cloneOfData = Effect.gen(function* () {
  const repo = yield* repoOf(yield* Environment)
  if (!repo.git)
    return yield* engineError(
      'missing_data',
      `${repo.root} não é um repositório git: o export da noite faz commit no clone do filmes-dados`,
    )
  return yield* Effect.sync(() => realpathSync(repo.root))
})

/** The nightly backup, export and push, once; see the header. */
export const nightlyBackup = Effect.gen(function* () {
  yield* sqliteStoreOnly('o backup da noite')
  const env = yield* Environment
  const date = yield* (yield* Today).date
  const usersPath = yield* env.path('users')
  const copies = yield* backUp(usersPath, yield* env.path('backups'), date)

  const root = yield* cloneOfData
  const since = yield* lastExported(root)
  const lines = yield* changesAfter(usersPath, since)
  const exported = yield* exportData(root)
  const last = lines.at(-1)?.id ?? since
  const committed = yield* commit(root, {
    author: ENGINE_AUTHOR,
    message: commitMessage(date, lines, last),
  })
  const sha = committed
    ? (yield* git(root, ['rev-parse', 'HEAD'])).trim()
    : null
  const push = yield* (yield* DataStore).push
  return {
    date,
    ...copies,
    export: exported,
    changes: committed ? lines.length : 0,
    commit: sha,
    push,
  } satisfies NightlyBackup
})

/** Sleeps until 04:00, runs the job and logs what it did, forever. A
 * failure goes to the log and waits for the next night. */
const nightlySchedule = Effect.forever(
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* Effect.sleep(Duration.millis(nightlyDelay(now)))
    yield* nightlyBackup.pipe(
      Effect.flatMap((night) =>
        Effect.logInfo(
          `nightly ${night.date}: ${night.backup}, ${night.changes} changes, commit ${night.commit ?? 'none'}, ${night.push.pending} to push`,
        ),
      ),
      Effect.catchCause((cause) =>
        Effect.logError('nightly backup failed', cause),
      ),
    )
  }),
)

/** The nightly job of the process, with the sqlite store and a backup
 * folder; nothing otherwise (the git store pushes every write, and a
 * script never sets the folder). */
export const nightlyLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const env = yield* Environment
    if (env.dataStore === 'sqlite' && env.paths.backups !== undefined)
      yield* Effect.forkScoped(nightlySchedule)
  }),
)
