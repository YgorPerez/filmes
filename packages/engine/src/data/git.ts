import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  realpathSync,
} from 'node:fs'
import { dirname, join, posix } from 'node:path'
import {
  Effect,
  Schema,
  Clock,
  Queue,
  Redacted,
  Ref,
  Semaphore,
  type Scope,
} from 'effect'
import {
  engineError,
  type EngineError,
  type EnvironmentShape,
} from '../runtime/EngineError.ts'
import { spawn } from 'node:child_process'
import { observer } from '../sqlite/observer.ts'

// The documents of the git store: filmes-dados as a folder, each document a file at its relative path. The only
// module that touches the data folder with `node:fs`; everything else goes through `DataStore`.

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Code point order, as Python sorts str and paths. */
const byCodePoint = (a: string, b: string): number => {
  const x = Array.from(a)
  const y = Array.from(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = (x[i]?.codePointAt(0) ?? 0) - (y[i]?.codePointAt(0) ?? 0)
    if (d !== 0) return d
  }
  return x.length - y.length
}

/** A document's path, checked: relative, inside filmes-dados, with "/".
 * The empty path is filmes-dados itself. */
export const documentPath = (
  path: string,
): Effect.Effect<string, EngineError> =>
  Effect.suspend(() => {
    const clean = path === '' ? '' : posix.normalize(path)
    if (
      path.includes('\\') ||
      posix.isAbsolute(path) ||
      clean === '..' ||
      clean.startsWith('../')
    )
      return Effect.fail(
        engineError(
          'invalid_usage',
          `caminho fora do repo de dados: '${path}'`,
        ),
      )
    return Effect.succeed(clean === '.' ? '' : clean.replace(/\/$/, ''))
  })

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/** Every file under `folder`, as paths relative to `root`, skipping git's
 * own folder. */
export const filesUnder = (root: string, folder: string): string[] => {
  const out: string[] = []
  const walk = (relative: string) => {
    for (const entry of readdirSync(join(root, relative), {
      withFileTypes: true,
    })) {
      const path = relative === '' ? entry.name : `${relative}/${entry.name}`
      if (entry.isDirectory()) {
        if (path !== '.git') walk(path)
      } else if (entry.isFile()) out.push(path)
    }
  }
  const start = join(root, folder)
  if (existsSync(start) && statSync(start).isDirectory()) walk(folder)
  return out.sort(byCodePoint)
}

/** The folder's documents, for `DataStore`. */
export const folderDocuments = (env: EnvironmentShape) => {
  /** The absolute file of a document path. */
  const locate = (path: string) =>
    Effect.gen(function* () {
      const clean = yield* documentPath(path)
      const root = yield* env.path('data')
      return clean === '' ? root : join(root, clean)
    })
  return {
    locate,
    fileVersion: (path: string) =>
      Effect.map(locate(path), (file) => {
        const stat = statSync(file, { bigint: true, throwIfNoEntry: false })
        return stat?.isFile() ? `${stat.dev}:${stat.ino}:${stat.ctimeNs}` : null
      }),
    ready: Effect.gen(function* () {
      const root = yield* env.path('data')
      if (
        !(yield* Effect.sync(
          () => existsSync(root) && statSync(root).isDirectory(),
        ))
      )
        return yield* engineError(
          'missing_data',
          `repo de dados não encontrado em ${root}`,
        )
    }),
    readBytes: (path: string) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync((): Uint8Array | null => {
          if (!isFile(file)) return null
          const bytes = readFileSync(file)
          return new Uint8Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          )
        }),
      ),
    read: (path: string) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync(() =>
          isFile(file) ? utf8.decode(readFileSync(file)) : null,
        ),
      ),
    list: (prefix: string) =>
      Effect.gen(function* () {
        const folder = yield* documentPath(prefix)
        const root = yield* env.path('data')
        return yield* Effect.sync(() => filesUnder(root, folder))
      }),
    write: (path: string, content: string | Uint8Array) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync(() => {
          mkdirSync(dirname(file), { recursive: true })
          const temporary = `${file}.${process.pid}.tmp`
          try {
            writeFileSync(temporary, content)
            renameSync(temporary, file)
          } finally {
            rmSync(temporary, { force: true })
          }
        }),
      ),
    remove: (path: string) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync(() => rmSync(file, { force: true })),
      ),
  }
}

// `git` as a child process, for `DataStore`. Every call runs in one repository (filmes-dados), with hooks off, the
// messages in English and no prompt, and none of the caller's `GIT_*` variables: a `GIT_DIR` or a `GIT_INDEX_FILE`
// leaking from a hook that runs the tests would point git at another repository.

/** git refused, or could not run. At an edge it is `internal`. */
export class GitError extends Schema.TaggedError<
  GitError,
  { readonly brand: unique symbol }
>()('GitError', {
  message: Schema.String,
}) {}

interface GitResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** The last lines of what git said, for a message. */
const tail = (text: string): string =>
  text.trim().split('\n').slice(-5).join('\n')

/** The environment of a git call: the process's, without `GIT_*`, plus
 * `extra`. */
const gitEnv = (
  extra: Readonly<Record<string, string>>,
): Record<string, string | undefined> => {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env))
    if (!name.startsWith('GIT_')) env[name] = value
  return {
    ...env,
    LC_ALL: 'C',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_NOSYSTEM: '1',
    ...extra,
  }
}

/** One git call in `cwd`, whatever its exit code. Interrupting the fiber
 * kills git. */
export const runGit = (
  cwd: string,
  args: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): Effect.Effect<GitResult, GitError> =>
  Effect.tryPromise({
    try: (signal) =>
      new Promise<GitResult>((resolve, reject) => {
        observer?.gitFork()
        const child = spawn(
          'git',
          [
            '-c',
            'core.hooksPath=/dev/null',
            '-c',
            'commit.gpgSign=false',
            ...args,
          ],
          {
            cwd,
            env: gitEnv(extra),
            signal,
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        )
        let stdout = ''
        let stderr = ''
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
          stdout += chunk
        })
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
          stderr += chunk
        })
        child.on('error', reject)
        child.on('close', (code) =>
          resolve({ code: code ?? -1, stdout, stderr }),
        )
      }),
    catch: (cause) =>
      new GitError({
        message: `git ${args[0] ?? ''}: ${cause instanceof Error ? cause.message : String(cause)}`,
      }),
  })

/** One git call that must exit with 0; its stdout. */
export const git = (
  cwd: string,
  args: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): Effect.Effect<string, GitError> =>
  Effect.flatMap(runGit(cwd, args, extra), (result) =>
    result.code === 0
      ? Effect.succeed(result.stdout)
      : Effect.fail(
          new GitError({
            message: `git ${args[0] ?? ''} exited with ${result.code}: ${tail(result.stderr || result.stdout)}`,
          }),
        ),
  )

// The push of filmes-dados to its remote (ADR 0005, ADR 0010): the commits ahead of the remote-tracking branch are
// the queue, so a restart loses nothing. A background fiber pushes, kicked by each commit and once when the engine
// starts, and retried with a growing wait while it fails; `status` gives what the admin banner needs. The git store
// commits each write; the sqlite store commits once a night (`nightly.ts`, #480), a commit with no parent that
// replaces the last one (#825), so its push is forced with a lease: it overwrites only what this clone last pushed
// or fetched, and a remote that moved since is a failure like any other. Both push through here, with the deploy
// key (`FILMES_DATA_KEY`) and to `FILMES_DATA_REMOTE`.

/** The push queue, as the admin banner shows it. */
export interface PushStatus {
  /** A remote is configured (`FILMES_DATA_REMOTE`) and filmes-dados is a
   * repository: pushes happen. */
  readonly enabled: boolean
  /** Commits not on the remote yet. */
  readonly pending: number
  /** Failed attempts in a row; 0 after a push that worked. */
  readonly failures: number
  /** When the current run of failures began (ISO 8601), or null. */
  readonly failingSince: string | null
  /** What git said on the last failure, without the deploy key's path. */
  readonly lastError: string | null
  /** Pushes keep failing: show the banner to `admin: true` Pessoas. */
  readonly alert: boolean
  /** When a push last worked in this process (ISO 8601), or null. */
  readonly lastPushedAt: string | null
  /** The subjects of the commits in the queue, newest first, at most
   * `QUEUED_SHOWN`. */
  readonly queued: ReadonlyArray<string>
}

/** How many of the queued commits the status names. */
const QUEUED_SHOWN = 5

/** Failed attempts in a row before the banner shows. */
export const ALERT_AFTER_FAILURES = 3

/** The wait before retrying a failed push doubles from the first to the
 * last; a write or a restart retries at once. */
const RETRY_FIRST = '1 minute'
const RETRY_LAST_MINUTES = 30

export const REMOTE = 'origin'

interface Failures {
  readonly count: number
  readonly since: number | null
  readonly lastError: string | null
}

const NO_FAILURES: Failures = { count: 0, since: null, lastError: null }

/** The data folder as a repository: its path, and whether git is on. */
export interface Repo {
  readonly root: string
  readonly git: boolean
}

/** A path as one word of the shell command git runs for ssh. */
const shellQuote = (word: string): string =>
  `'${word.replaceAll("'", `'\\''`)}'`

/** The data folder, and whether it is the top of its own repository. */
const openRepoIn = (
  documents: ReturnType<typeof folderDocuments>,
  remote: string | undefined,
): Effect.Effect<Repo, EngineError> =>
  Effect.gen(function* () {
    yield* documents.ready
    const root = yield* documents.locate('')
    const top = yield* runGit(root, ['rev-parse', '--show-toplevel']).pipe(
      Effect.orElseSucceed(() => undefined),
    )
    const isRepo =
      top !== undefined &&
      top.code === 0 &&
      (yield* Effect.sync(
        () => realpathSync(top.stdout.trim()) === realpathSync(root),
      ))
    if (!isRepo && remote !== undefined)
      return yield* engineError(
        'missing_data',
        `repo de dados em ${root} não é um repositório git, e FILMES_DATA_REMOTE pede o push`,
      )
    return { root, git: isRepo }
  })

const scrub = (text: string, keyPath: string | undefined): string => {
  let clean = text.replace(/\/\/[^/@\s]*@/g, '//')
  if (keyPath !== undefined) clean = clean.replaceAll(keyPath, '<chave>')
  return clean
}

const branchOf = (root: string) =>
  Effect.map(git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']), (out) =>
    out.trim(),
  )

/** What the remote-tracking branch names, or '' (the remote branch must
 * not exist) before the first fetch or push. */
const trackingOf = (root: string, branch: string) =>
  Effect.map(
    runGit(root, [
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/remotes/${REMOTE}/${branch}`,
    ]),
    (result) => (result.code === 0 ? result.stdout.trim() : ''),
  )

/** The commits not on the remote yet: how many, and the subjects of the
 * newest. */
const queueIn = (root: string, branch: string) =>
  Effect.gen(function* () {
    const tracking = `refs/remotes/${REMOTE}/${branch}`
    const known = yield* runGit(root, [
      'rev-parse',
      '--verify',
      '--quiet',
      tracking,
    ])
    const range = known.code === 0 ? `${tracking}..HEAD` : 'HEAD'
    const count = Number(
      (yield* git(root, ['rev-list', '--count', range])).trim(),
    )
    const subjects =
      count === 0
        ? ''
        : yield* git(root, [
            'log',
            `--max-count=${QUEUED_SHOWN}`,
            '--format=%s',
            range,
          ])
    return {
      pending: count,
      queued: subjects.split('\n').filter((line) => line !== ''),
    }
  })

const pendingIn = (root: string, branch: string) =>
  Effect.map(queueIn(root, branch), (queue) => queue.pending)

/** The remote named `origin` points at `FILMES_DATA_REMOTE`. */
const ensureRemote = (root: string, url: string) =>
  Effect.gen(function* () {
    const current = yield* runGit(root, ['remote', 'get-url', REMOTE])
    if (current.code !== 0) yield* git(root, ['remote', 'add', REMOTE, url])
    else if (current.stdout.trim() !== url)
      yield* git(root, ['remote', 'set-url', REMOTE, url])
  })

const sshEnv = (keyPath: string | undefined): Record<string, string> =>
  keyPath === undefined
    ? {}
    : {
        GIT_SSH_COMMAND: [
          'ssh',
          '-F /dev/null',
          `-i ${shellQuote(keyPath)}`,
          '-o IdentitiesOnly=yes',
          '-o BatchMode=yes',
          '-o StrictHostKeyChecking=accept-new',
          `-o UserKnownHostsFile=${shellQuote(`${keyPath}.known_hosts`)}`,
        ].join(' '),
      }

/** What the push side of the store shares. */
interface Pushing {
  readonly openRepo: Effect.Effect<Repo, EngineError>
  readonly remote: string | undefined
  readonly keyPath: string | undefined
  /** Each push replaces the remote branch (the sqlite store's nightly
   * export), with a lease. */
  readonly replaces: boolean
  readonly failures: Ref.Ref<Failures>
  /** When a push last worked, in this process. */
  readonly lastPushed: Ref.Ref<number | null>
}

const NO_QUEUE = { pending: 0, queued: [] } as const

const iso = (time: number | null) =>
  time === null ? null : new Date(time).toISOString()

const statusWith = (
  pushing: Pushing,
  queue: { pending: number; queued: ReadonlyArray<string> },
  enabled: boolean,
) =>
  Effect.gen(function* () {
    const f = yield* Ref.get(pushing.failures)
    const lastPushed = yield* Ref.get(pushing.lastPushed)
    return {
      enabled,
      pending: queue.pending,
      failures: f.count,
      failingSince: iso(f.since),
      lastError: f.lastError,
      alert: f.count >= ALERT_AFTER_FAILURES,
      lastPushedAt: iso(lastPushed),
      queued: queue.queued,
    } satisfies PushStatus
  })

const alertStatusOf = (pushing: Pushing): Effect.Effect<PushStatus> =>
  statusWith(pushing, NO_QUEUE, pushing.remote !== undefined)

const queueStatus = (pushing: Pushing): Effect.Effect<PushStatus> =>
  Effect.gen(function* () {
    if (pushing.remote === undefined)
      return yield* statusWith(pushing, NO_QUEUE, false)
    const repo = yield* pushing.openRepo
    if (!repo.git) return yield* statusWith(pushing, NO_QUEUE, false)
    const branch = yield* branchOf(repo.root)
    return yield* statusWith(pushing, yield* queueIn(repo.root, branch), true)
  }).pipe(
    Effect.catch((error) =>
      Effect.flatMap(Ref.get(pushing.failures), (f) =>
        statusWith(pushing, NO_QUEUE, true).pipe(
          Effect.map((s) => ({
            ...s,
            lastError: f.lastError ?? scrub(error.message, pushing.keyPath),
          })),
        ),
      ),
    ),
  )

const failed = (pushing: Pushing, message: string) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Ref.update(pushing.failures, (f) => ({
      count: f.count + 1,
      since: f.since ?? now,
      lastError: scrub(message, pushing.keyPath),
    })),
  )

const attempt = (pushing: Pushing, url: string) =>
  Effect.gen(function* () {
    const repo = yield* pushing.openRepo
    const branch = yield* branchOf(repo.root)
    if ((yield* pendingIn(repo.root, branch)) === 0) return false
    yield* ensureRemote(repo.root, url)
    const lease = pushing.replaces
      ? [
          `--force-with-lease=refs/heads/${branch}:${yield* trackingOf(repo.root, branch)}`,
        ]
      : []
    yield* git(
      repo.root,
      ['push', '--quiet', ...lease, REMOTE, `HEAD:refs/heads/${branch}`],
      sshEnv(pushing.keyPath),
    )
    return true
  })

const pushWith = (
  pushing: Pushing,
  pushLock: Semaphore.Semaphore,
): Effect.Effect<PushStatus> =>
  pushing.remote === undefined
    ? statusWith(pushing, NO_QUEUE, false)
    : pushLock.withPermits(1)(
        attempt(pushing, pushing.remote).pipe(
          Effect.matchEffect({
            onFailure: (error) => failed(pushing, error.message),
            onSuccess: (pushed) =>
              Effect.gen(function* () {
                yield* Ref.set(pushing.failures, NO_FAILURES)
                if (pushed)
                  yield* Ref.set(
                    pushing.lastPushed,
                    yield* Clock.currentTimeMillis,
                  )
              }),
          }),
          Effect.andThen(queueStatus(pushing)),
        ),
      )

/** Waits for a kick, then pushes until the queue is empty, waiting longer
 * after each failure; a kick cuts the wait short. */
const drain = (kicks: Queue.Queue<void>, push: Effect.Effect<PushStatus>) =>
  Effect.gen(function* () {
    yield* Queue.take(kicks)
    let wait = 1
    for (;;) {
      const after = yield* push
      if (after.pending === 0 || after.failures === 0) return
      yield* Queue.take(kicks).pipe(
        Effect.timeoutOption(wait === 1 ? RETRY_FIRST : `${wait} minutes`),
      )
      wait = Math.min(wait * 2, RETRY_LAST_MINUTES)
    }
  })

/** `env`'s filmes-dados as a repository; see `Pusher.openRepo`. */
export const repoOf = (env: EnvironmentShape) =>
  openRepoIn(folderDocuments(env), env.dataRemote)

/** The push side of a store over filmes-dados. */
interface Pusher {
  /** The data folder, and whether it is the top of its own repository;
   * `missing_data` when it is not one and a remote is set. */
  readonly openRepo: Effect.Effect<Repo, EngineError>
  /** Pushes what is queued, now, after any push already running. */
  readonly push: Effect.Effect<PushStatus>
  /** The queue as it is. */
  readonly status: Effect.Effect<PushStatus>
  /** The in-memory failure state, with no git subprocesses. */
  readonly alertStatus: Effect.Effect<PushStatus>
  /** Wakes the background push. */
  readonly kick: Effect.Effect<void>
}

/** The pusher of `env`'s filmes-dados. With a remote, its background fiber
 * lives as long as the scope and is kicked once at the start. */
export const makePusher = (
  env: EnvironmentShape,
): Effect.Effect<Pusher, never, Scope.Scope> =>
  Effect.gen(function* () {
    const remote = env.dataRemote
    const pushing: Pushing = {
      openRepo: repoOf(env),
      remote,
      keyPath:
        env.dataKey === undefined ? undefined : Redacted.value(env.dataKey),
      replaces: env.dataStore === 'sqlite',
      failures: yield* Ref.make<Failures>(NO_FAILURES),
      lastPushed: yield* Ref.make<number | null>(null),
    }
    const pushLock = yield* Semaphore.make(1)
    const kicks = yield* Queue.sliding<void>(1)
    const push = pushWith(pushing, pushLock)
    const kick = Effect.asVoid(Queue.offer(kicks, undefined))
    if (remote !== undefined) {
      yield* Effect.forkScoped(Effect.forever(drain(kicks, push)))
      yield* kick
    }
    return {
      openRepo: pushing.openRepo,
      push,
      status: queueStatus(pushing),
      alertStatus: alertStatusOf(pushing),
      kick,
    }
  })
