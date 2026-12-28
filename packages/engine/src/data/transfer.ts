import {
  readFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmdirSync,
  rmSync,
  writeFileSync,
  realpathSync,
  renameSync,
} from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { Effect, Clock, DateTime, Layer } from 'effect'
import {
  Environment,
  engineError,
  TIME_ZONE,
  Today,
} from '../runtime/EngineError.ts'
import {
  DataStore,
  writeAccounts,
  ENGINE_AUTHOR,
  identity,
  releaseUsers,
  openUsers,
} from './DataStore.ts'
import {
  git,
  runGit,
  filesUnder,
  REMOTE,
  repoOf,
  type PushStatus,
} from './git.ts'
import { forgetOldOpens } from '../households/platform-opens.ts'
import type { DatabasePool } from '../sqlite/pool.ts'
import {
  CATALOG_ADDITIONS_PATH,
  formatAdditions,
  parseAdditions,
} from './catalog-additions.ts'

// `data:import` (#477): the migration of filmes-dados into users.sqlite. Every file git tracks in the work tree
// goes into `documents` byte for byte, in one transaction whose `changes` row names the HEAD it came from, but the
// list of the Títulos acrescentados (`catalog-additions.ts`), which goes into its own table. It
// refuses a work tree with anything uncommitted (what is not in a commit would be lost to the backup), a store that
// already has documents, and any store but the sqlite one.

export interface DataImported {
  /** How many documents came in. */
  readonly files: number
  /** The commit of filmes-dados they came from. */
  readonly head: string
}

/** The store must be users.sqlite, for `data:import` and `data:export`. */
const sqliteStoreOnly = (operation: string) =>
  Effect.flatMap(Environment, (env) =>
    env.dataStore === 'sqlite'
      ? Effect.void
      : Effect.fail(
          engineError(
            'invalid_usage',
            `${operation} trabalha sobre o users.sqlite: rode com FILMES_DATA_STORE=sqlite`,
          ),
        ),
  )

/** The root of the work tree at `folder`, which must be its top. */
const workTree = (folder: string) =>
  Effect.gen(function* () {
    const top = yield* runGit(folder, ['rev-parse', '--show-toplevel'])
    if (top.code !== 0 || resolve(top.stdout.trim()) !== resolve(folder))
      return yield* engineError(
        'invalid_usage',
        `${folder} não é a raiz de um repositório git`,
      )
    const dirty = (yield* git(folder, [
      'status',
      '--porcelain',
      '--untracked-files=all',
    ]))
      .split('\n')
      .filter((line) => line !== '')
    if (dirty.length > 0)
      return yield* engineError(
        'invalid_usage',
        `${folder} tem mudanças fora de um commit: ${dirty.slice(0, 5).join(', ')}`,
      )
  })

/** The tracked files, each a regular file (a symlink or a submodule has no
 * bytes of its own to copy). */
const trackedFiles = (folder: string) =>
  Effect.gen(function* () {
    const entries = (yield* git(folder, ['ls-files', '--stage', '-z']))
      .split('\0')
      .filter((entry) => entry !== '')
    const paths: string[] = []
    for (const entry of entries) {
      const [info = '', path = ''] = entry.split('\t')
      if (!info.startsWith('100'))
        return yield* engineError(
          'invalid_data',
          `${path} não é um arquivo comum e não cabe no users.sqlite`,
        )
      paths.push(path)
    }
    return paths
  })

/** Copies the work tree at `folder` into the empty users.sqlite. */
export const importData = (folder: string) =>
  Effect.gen(function* () {
    yield* sqliteStoreOnly('data:import')
    const root = resolve(folder)
    yield* workTree(root)
    const head = (yield* git(root, ['rev-parse', 'HEAD'])).trim()
    const paths = yield* trackedFiles(root)
    const store = yield* DataStore
    if ((yield* store.list('')).length > 0)
      return yield* engineError(
        'invalid_usage',
        `${yield* store.locate('')} já tem documentos: o import só entra num users.sqlite vazio`,
      )
    yield* store.transactionFiles(
      {
        author: ENGINE_AUTHOR,
        message: `imported from filmes-dados ${head}`,
      },
      () =>
        Effect.forEach(
          paths,
          (path) =>
            Effect.flatMap(
              Effect.sync(() => readFileSync(join(root, path))),
              (bytes) =>
                // The list of the Títulos acrescentados is a table of its own.
                path === CATALOG_ADDITIONS_PATH
                  ? Effect.flatMap(
                      parseAdditions(bytes.toString('utf8')),
                      store.addToCatalog,
                    )
                  : store.write(path, bytes),
            ),
          { discard: true },
        ),
    )
    return { files: paths.length, head } satisfies DataImported
  })

// `data:export` (#477, and the nightly export of #480): users.sqlite back to a filmes-dados tree. Each document is
// written at its path, byte for byte, and the list of the Títulos acrescentados as its JSON Lines; a file the store no
// longer has is removed, with the folders it leaves empty; `.git` is never touched. The documents are read inside
// one transaction, so the tree is the store at one moment even while the app writes (a transaction that changes
// nothing records no `changes` row).
//
// The folder must be missing, empty, or a git work tree: the export removes what the store lacks, and never does
// that to an unrelated folder.

export interface DataExported {
  /** How many documents the tree has. */
  readonly files: number
  /** How many files changed or came in. */
  readonly written: number
  /** How many files were removed. */
  readonly removed: number
}

const mayExportTo = (root: string) =>
  !existsSync(root) ||
  existsSync(join(root, '.git')) ||
  readdirSync(root).length === 0

/** Removes the folders under `root` that are left empty, but `.git`. */
const removeEmptyFolders = (root: string, relative = ''): boolean => {
  let empty = true
  for (const entry of readdirSync(join(root, relative), {
    withFileTypes: true,
  })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`
    if (
      entry.isDirectory() &&
      path !== '.git' &&
      removeEmptyFolders(root, path)
    )
      rmdirSync(join(root, path))
    else empty = false
  }
  return empty
}

/** Writes `bytes` at `file` unless it already has them. */
const writeIfChanged = (file: string, bytes: Uint8Array): boolean => {
  if (existsSync(file) && readFileSync(file).equals(bytes)) return false
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
  return true
}

/** The documents of users.sqlite, at one moment, by path. */
const snapshot = Effect.gen(function* () {
  const store = yield* DataStore
  return yield* store.transactionFiles(
    { author: ENGINE_AUTHOR, message: 'export' },
    () =>
      Effect.gen(function* () {
        const documents = new Map<string, Uint8Array>()
        for (const path of yield* store.list('')) {
          const bytes = yield* store.readBytes(path)
          if (bytes !== null) documents.set(path, bytes)
        }
        const additions = yield* store.keptAdditions
        if (additions.length > 0)
          documents.set(
            CATALOG_ADDITIONS_PATH,
            new TextEncoder().encode(formatAdditions(additions)),
          )
        return documents
      }),
  )
})

/** Writes users.sqlite as a tree at `folder`. */
export const exportData = (folder: string) =>
  Effect.gen(function* () {
    yield* sqliteStoreOnly('data:export')
    const root = resolve(folder)
    if (!(yield* Effect.sync(() => mayExportTo(root))))
      return yield* engineError(
        'invalid_usage',
        `${root} tem arquivos e não é um repositório git: o export só escreve numa pasta vazia ou no filmes-dados`,
      )
    const documents = yield* snapshot
    return yield* Effect.sync((): DataExported => {
      mkdirSync(root, { recursive: true })
      const stale = filesUnder(root, '').filter((path) => !documents.has(path))
      for (const path of stale) rmSync(join(root, path))
      removeEmptyFolders(root)
      let written = 0
      for (const [path, bytes] of documents)
        if (writeIfChanged(join(root, path), bytes)) written++
      return { files: documents.size, written, removed: stale.length }
    })
  })

// The nightly backup of users.sqlite (#480, ADR 0010), once a night at 04:00 in São Paulo, in the app's own
// process:
//
// 1. `VACUUM INTO` a copy `users-<date>.sqlite` in the backup folder
//    (`FILMES_BACKUPS`), keeping the 7 newest and, before them, the newest
//    copy of each of 4 weeks (from Monday). No copy is kept 30 days or more,
//    whatever that rule says (#825): a Pessoa erased today is in no copy
//    after 30 days, even when the job failed for weeks. The old ones go
//    first, so a `VACUUM INTO` that fails still removes them. Other files
//    there stay.
// 2. `exportData` into the clone of filmes-dados (`FILMES_DADOS`), and one
//    commit "nightly export <date>" by `filmes`, with no parent: it replaces
//    the branch, so filmes-dados keeps no history of what was erased
//    (#825, ADR 0010). Its body is one line per `changes` row since the
//    last commit the remote got (author name and message, never the
//    e-mail), and a `Last-Change: <id>` trailer says where the next one
//    starts. An export that changes nothing makes no commit when HEAD is
//    already such a root; over a HEAD with parents it still makes one, so
//    the old history leaves the clone and the remote (#917).
// 3. The push, with the deploy key, by the store's push queue (`push.ts`),
//    which forces it with a lease on what the remote had: a failure is
//    retried in the background and shows in the admin banner like any
//    other. After it, the clone drops its reflog and unreachable objects,
//    so the replaced commits leave it too.
//
// The changes are read before the export, so a write between the two goes to git tonight and is listed tomorrow: a
// message may come a night late, never lost; a night whose push failed is listed again with the next. The schedule
// runs only with the sqlite store and a backup folder (`nightlyLayer`); `nightlyBackup` runs it once.

/** The hour of the night the job runs, in São Paulo. */
const NIGHTLY_HOUR = 4

const DAILY_COPIES = 7
const WEEKLY_COPIES = 4
/** A copy this many days old or more is removed, whatever the rotation
 * keeps: the 30 days the erasure of a Pessoa promises. */
const MAX_COPY_AGE_DAYS = 30
const DAY_MS = 86_400_000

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

/** Milliseconds from `now` to the next `hour` o'clock in São Paulo (at the
 * hour sharp, the next day's). */
export const delayToHour = (now: number, hour: number): number => {
  const here = DateTime.makeZonedUnsafe(now, { timeZone: TIME_ZONE })
  let next = DateTime.setParts(here, {
    hour,
    minute: 0,
    second: 0,
    millisecond: 0,
  })
  if (DateTime.toEpochMillis(next) <= now)
    next = DateTime.add(next, { days: 1 })
  return DateTime.toEpochMillis(next) - now
}

/** The wait until the next 04:00 in São Paulo. */
export const nightlyDelay = (now: number) => delayToHour(now, NIGHTLY_HOUR)

/** The Monday of a `YYYY-MM-DD` date's week. */
const weekOf = (date: string): string => {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

/** The copies, newest first. */
const copiesIn = (names: readonly string[]): string[] =>
  names
    .filter((name) => COPY.test(name))
    .sort()
    .reverse()

/** The copies made `MAX_COPY_AGE_DAYS` or more before `date`. */
const tooOld = (names: readonly string[], date: string): string[] =>
  copiesIn(names).filter(
    (name) =>
      Date.parse(date) - Date.parse(COPY.exec(name)![1]!) >=
      MAX_COPY_AGE_DAYS * DAY_MS,
  )

/** The copies the rotation removes: all but the 7 newest and, older than
 * them, the newest of each of 4 weeks. */
const stale = (names: readonly string[]): string[] => {
  const copies = copiesIn(names)
  const weeks = new Set<string>()
  return copies.slice(DAILY_COPIES).filter((name) => {
    const week = weekOf(COPY.exec(name)![1]!)
    if (weeks.has(week) || weeks.size === WEEKLY_COPIES) return true
    weeks.add(week)
    return false
  })
}

/** Removes the copies `pick` names, and says which. */
const removeCopies = (folder: string, pick: (names: string[]) => string[]) =>
  Effect.sync(() => {
    const removed = pick(readdirSync(folder))
    for (const name of removed) rmSync(join(folder, name))
    return removed
  })

/** The copies too old to keep, then `VACUUM INTO` tonight's copy
 * (replacing one of the same day), then the rotation. */
const backUp = (
  pool: DatabasePool,
  usersPath: string,
  folder: string,
  date: string,
) =>
  Effect.gen(function* () {
    const target = join(folder, `users-${date}.sqlite`)
    const part = `${target}.part`
    yield* Effect.sync(() => {
      mkdirSync(folder, { recursive: true })
      rmSync(part, { force: true })
    })
    const old = yield* removeCopies(folder, (names) => tooOld(names, date))
    yield* Effect.acquireUseRelease(
      openUsers(pool, usersPath),
      (db) => Effect.sync(() => db.prepare('VACUUM INTO ?').run(part)),
      releaseUsers(pool),
    )
    yield* Effect.sync(() => renameSync(part, target))
    const rotated = yield* removeCopies(folder, stale)
    return { backup: target, removed: [...old, ...rotated] }
  })

/** The commit the remote got last: its remote-tracking branch, or HEAD
 * before the first push or without a remote. */
const lastPushed = (root: string) =>
  Effect.gen(function* () {
    const branch = yield* runGit(root, [
      'symbolic-ref',
      '--quiet',
      '--short',
      'HEAD',
    ])
    const tracking = `refs/remotes/${REMOTE}/${branch.stdout.trim()}`
    const known = yield* runGit(root, [
      'rev-parse',
      '--verify',
      '--quiet',
      tracking,
    ])
    return known.code === 0 ? tracking : 'HEAD'
  })

/** The `changes` id the last commit the remote got reached; 0 before the
 * first. */
const lastExported = (root: string) =>
  Effect.gen(function* () {
    const result = yield* runGit(root, [
      'log',
      '-1',
      `--grep=^${TRAILER}: [0-9]`,
      `--format=%(trailers:key=${TRAILER},valueonly)`,
      yield* lastPushed(root),
    ])
    return result.code === 0 ? Number(result.stdout.trim()) || 0 : 0
  })

/** The export as one commit with no parent, which the branch HEAD names
 * then points at; null, and no commit, only when HEAD is already a root
 * with that tree. A HEAD with parents is replaced even with the same tree,
 * or the clone and the remote would keep the old history (#917). */
const replaceHead = (root: string, message: string) =>
  Effect.gen(function* () {
    yield* git(root, ['add', '--all'])
    const tree = (yield* git(root, ['write-tree'])).trim()
    const before = yield* runGit(root, [
      'rev-parse',
      '--verify',
      '--quiet',
      'HEAD^{tree}',
    ])
    const parent = yield* runGit(root, [
      'rev-parse',
      '--verify',
      '--quiet',
      'HEAD^',
    ])
    if (before.code === 0 && before.stdout.trim() === tree && parent.code !== 0)
      return null
    const sha = (yield* git(
      root,
      ['commit-tree', tree, '-m', message],
      identity(ENGINE_AUTHOR),
    )).trim()
    yield* git(root, ['update-ref', 'HEAD', sha])
    return sha
  })

/** The clone forgets the commits nothing names any more: the ones the
 * export replaced and the remote has too. */
const forgetReplaced = (root: string) =>
  Effect.gen(function* () {
    yield* git(root, ['reflog', 'expire', '--expire=now', '--all'])
    yield* git(root, ['gc', '--quiet', '--prune=now'])
  })

interface ChangeLine {
  readonly id: number
  readonly author: string
  readonly message: string
}

const changesAfter = (pool: DatabasePool, usersPath: string, id: number) =>
  Effect.acquireUseRelease(
    openUsers(pool, usersPath),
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
    releaseUsers(pool),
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
  yield* writeAccounts((db) => forgetOldOpens(db, date))
  const usersPath = yield* env.path('users')
  const copies = yield* backUp(
    env.usersPool,
    usersPath,
    yield* env.path('backups'),
    date,
  )

  const root = yield* cloneOfData
  const since = yield* lastExported(root)
  const lines = yield* changesAfter(env.usersPool, usersPath, since)
  const exported = yield* exportData(root)
  const last = lines.at(-1)?.id ?? since
  const sha = yield* replaceHead(root, commitMessage(date, lines, last))
  const push = yield* (yield* DataStore).push
  yield* forgetReplaced(root)
  return {
    date,
    ...copies,
    export: exported,
    changes: sha === null ? 0 : lines.length,
    commit: sha,
    push,
  } satisfies NightlyBackup
})

/** Sleeps on a timer that does not hold the process: the app's server
 * closes on SIGTERM (a swap's `docker stop`) and the process then ends,
 * where a plain sleep until 04:00 kept it up until the SIGKILL (#483). */
export const sleepWithoutHolding = (ms: number) =>
  Effect.callback<void>((resume) => {
    const timer = setTimeout(() => resume(Effect.void), ms)
    timer.unref()
    return Effect.sync(() => clearTimeout(timer))
  })

/** Sleeps until 04:00, runs the job and logs what it did, forever. A
 * failure goes to the log and waits for the next night. */
const nightlySchedule = Effect.forever(
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* sleepWithoutHolding(nightlyDelay(now))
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

// Every document of the store at once, and a set of them written into an empty store, for `pnpm anon:copy` (#1005):
// it reads the pulled users.sqlite through one engine, changes the documents outside the engine, and writes them
// into a new users.sqlite through another. Both go through `DataStore`, as all user data does (ADR 0010).

/** A document as the store keeps it: its path and its bytes. */
export interface StoredDocument {
  readonly path: string
  readonly body: Uint8Array
}

/** Every document of the store, in path order. */
export const allDocuments = Effect.gen(function* () {
  const store = yield* DataStore
  const documents: StoredDocument[] = []
  for (const path of yield* store.list('')) {
    const body = yield* store.readBytes(path)
    if (body !== null) documents.push({ path, body })
  }
  return documents
})

/** Writes the documents into the empty users.sqlite, in one transaction
 * whose `changes` row says `message`. */
export const writeDocuments = (
  documents: readonly StoredDocument[],
  message: string,
) =>
  Effect.gen(function* () {
    yield* sqliteStoreOnly('writeDocuments')
    const store = yield* DataStore
    if ((yield* store.list('')).length > 0)
      return yield* engineError(
        'invalid_usage',
        `${yield* store.locate('')} já tem documentos: a cópia só entra num users.sqlite vazio`,
      )
    yield* store.transactionFiles({ author: ENGINE_AUTHOR, message }, () =>
      Effect.forEach(
        documents,
        (document) => store.write(document.path, document.body),
        { discard: true },
      ),
    )
    return documents.length
  })
