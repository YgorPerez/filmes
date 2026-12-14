// Everything that reads or writes filmes-dados goes through here: the
// documents of the user data, keyed by their path relative to filmes-dados
// (`people/<slug>.md`, `sessions/<id>.md`, `imports/<slug>/<file>`), and the
// transaction that writes them (ADR 0005). The codecs (`people/people.ts`,
// `sessions/file.ts`, `imports/stored.ts`...) turn a document into a Pessoa,
// a Session or an import file; a new kind of user data is a new codec under
// a new path prefix, nothing else.
//
//     const store = yield* DataStore
//     const text = yield* store.read('people/bruno.md')    // null if none
//     const paths = yield* store.list('sessions')          // 'sessions/x.md'...
//     yield* store.transaction({ author, message: 'veto bruno: terror' }, (db) =>
//       Effect.gen(function* () {
//         yield* store.write('people/bruno.md', text)     // or bytes
//         yield* db.run('INSERT ...')                     // same transaction
//       }),
//     )
//
// `read` gives the text (strict UTF-8), `readBytes` the bytes of an import
// file, `remove` deletes (a missing one is fine), `locate` names where a
// document is for an error message, and `ready` fails with `missing_data`
// when filmes-dados is not there. A path that leaves filmes-dados is
// `invalid_usage`; without `FILMES_DADOS` every call is `missing_config`.
// Only `src/data/` touches the data folder (a test guards it).
//
// This is the git store: filmes-dados as a folder (`folder.ts`), committed.
// The lock is `Sqlite.write`'s: one write at a time per process, database
// writes included. Inside a transaction, in order: the work tree must start
// clean (what is left of a write that never committed, e.g. a process killed
// halfway, is set aside in `git stash`, never deleted); the use writes the
// documents and the database; `git add -A` and one commit, authored and
// committed by the Pessoa who asked; then SQLite's COMMIT. A use or a commit
// that fails restores the work tree to HEAD (only that write's changes are
// there) and the database rolls back. A commit is never undone: once it
// exists the write counts, pushed or not.
//
// The push runs outside the lock, in a background fiber kicked by each
// write (`push.ts`). `status` gives what the admin banner needs.
//
// filmes-dados is committed to only when it is the top of its own git
// repository. Otherwise (the test fixture, a copy of it, the Python
// developer's `tests/fixture/dados` inside this repository) a transaction
// only takes the lock: no commit, no push. With `FILMES_DATA_REMOTE` set, a
// data folder that is not a repository is an error.

import { existsSync } from 'node:fs'
import { Clock, Context, Effect, Layer } from 'effect'
import type { Person } from '../people/Person.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { folderDocuments } from './folder.ts'
import { git, GitError, runGit } from './git.ts'
import { makePusher, type PushStatus, type Repo } from './push.ts'

export { ALERT_AFTER_FAILURES, type PushStatus } from './push.ts'

/** Who a commit is by: the logged-in Pessoa, from her frontmatter. */
export interface Author {
  readonly name: string
  readonly email: string
}

/** A Pessoa as a commit's author. One without `email:` signs with an empty
 * one (only a Dono, who has it, logs in). */
export const authorOf = (person: Person): Author => ({
  name: person.name,
  email: person.email ?? '',
})

/** The author of a write no logged-in Pessoa asked for: the command line,
 * a script. */
export const ENGINE_AUTHOR: Author = { name: 'filmes', email: '' }

export interface WriteOptions {
  readonly author: Author
  /** The commit message: what the action was. */
  readonly message: string
}

/** The git author and committer of a commit by `author`. */
export const identity = (author: Author): Record<string, string> => ({
  GIT_AUTHOR_NAME: author.name,
  GIT_AUTHOR_EMAIL: author.email,
  GIT_COMMITTER_NAME: author.name,
  GIT_COMMITTER_EMAIL: author.email,
})

const changes = (root: string) =>
  Effect.map(
    git(root, ['status', '--porcelain', '-z', '--untracked-files=all']),
    (out) => out !== '',
  )

/** What a write that never committed left in the work tree goes to
 * `git stash`, so nothing is lost and the tree is clean. */
const setAside = (root: string, author: Author) =>
  Effect.gen(function* () {
    if (!(yield* changes(root))) return
    const now = new Date(yield* Clock.currentTimeMillis).toISOString()
    yield* git(
      root,
      [
        'stash',
        'push',
        '--include-untracked',
        '--quiet',
        '-m',
        `filmes: changes left outside a commit, set aside at ${now}`,
      ],
      identity(author),
    )
  })

/** Back to HEAD: the tree was clean when the write began, so only its
 * changes go. */
const discard = (root: string) =>
  git(root, ['reset', '--quiet', '--hard', 'HEAD']).pipe(
    Effect.andThen(git(root, ['clean', '--quiet', '-d', '--force'])),
    Effect.ignore,
  )

/** Stages everything and commits it, by `options.author`; false when
 * there was nothing to commit. */
const commit = (root: string, options: WriteOptions) =>
  Effect.gen(function* () {
    yield* git(root, ['add', '--all'])
    const staged = yield* runGit(root, ['diff', '--cached', '--quiet'])
    if (staged.code === 0) return false
    yield* git(
      root,
      ['commit', '--quiet', '--no-verify', '-m', options.message],
      identity(options.author),
    )
    return true
  })

/** Inside the lock: the use, then one commit of what it changed. */
const committed = <A, E, R>(
  openRepo: Effect.Effect<Repo, EngineError>,
  options: WriteOptions,
  use: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const repo = yield* openRepo
    if (!repo.git) return yield* use
    yield* setAside(repo.root, options.author)
    return yield* use.pipe(
      Effect.tap(() => commit(repo.root, options)),
      Effect.onError(() => discard(repo.root)),
    )
  })

/** What `DataStore` gives; see the header. */
export interface DataStoreShape {
  /** A read-only snapshot of Markdown folders, when the store can batch them. */
  readonly markdown?: (
    folders: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, string>, EngineError>
  /** The document's text, or null when there is none. */
  readonly read: (path: string) => Effect.Effect<string | null, EngineError>
  /** The document's bytes (an import file), or null when there is none. */
  readonly readBytes: (
    path: string,
  ) => Effect.Effect<Uint8Array | null, EngineError>
  /** Every document under the prefix (a folder), by its path, in code
   * point order; none when the folder is empty or missing. */
  readonly list: (
    prefix: string,
  ) => Effect.Effect<ReadonlyArray<string>, EngineError>
  /** Writes the document whole, text or bytes; a reader never sees half
   * of it. Inside a `transaction`, so it is committed. */
  readonly write: (
    path: string,
    content: string | Uint8Array,
  ) => Effect.Effect<void, EngineError>
  /** Deletes the document; one that is not there is fine. */
  readonly remove: (path: string) => Effect.Effect<void, EngineError>
  /** Folder changes outside users.sqlite, for the login cache. */
  readonly fileVersion?: (
    path: string,
  ) => Effect.Effect<string | null, EngineError>
  /** Where the document is, for an error message. */
  readonly locate: (path: string) => Effect.Effect<string, EngineError>
  /** Fails with `missing_data` when filmes-dados is not there. */
  readonly ready: Effect.Effect<void, EngineError>
  /** Runs `use` under the write lock, then commits what it changed in
   * filmes-dados, and queues the push. */
  readonly transaction: <A, E, R>(
    options: WriteOptions,
    use: (db: Connection) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | EngineError | SqliteError | GitError, R>
  /** As `transaction`, for documents the derived database only mirrors (a
   * Pessoa): without a database file, `use` gets null and only the
   * documents are written and committed, as Python's `sincronizar` skips a
   * missing database. */
  readonly transactionFiles: <A, E, R>(
    options: WriteOptions,
    use: (db: Connection | null) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | EngineError | SqliteError | GitError, R>
  /** Pushes what is queued, now, after any push already running. A
   * failure is recorded in the status, not returned. */
  readonly push: Effect.Effect<PushStatus>
  /** The queue as it is. */
  readonly status: Effect.Effect<PushStatus>
  /** The in-memory failure state for the admin banner, with no git forks. */
  readonly alertStatus: Effect.Effect<PushStatus>
}

const CurrentGitPaths = Context.Reference<Set<string> | null>(
  '@filmes/engine/data/DataStore/CurrentGitPaths',
  { defaultValue: () => null },
)

const trackGitPath = (path: string) =>
  Effect.flatMap(CurrentGitPaths, (paths) =>
    Effect.sync(() => {
      paths?.add(path)
    }),
  )

const withGitPaths = <A, E, R>(
  openRepo: Parameters<typeof committed>[0],
  options: Parameters<typeof committed>[1],
  paths: Set<string>,
  effect: Effect.Effect<A, E, R>,
) =>
  Effect.provideService(
    committed(openRepo, options, effect),
    CurrentGitPaths,
    paths,
  )

export class DataStore extends Context.Service<DataStore, DataStoreShape>()(
  '@filmes/engine/data/DataStore',
) {
  /** filmes-dados as a folder, committed to git when it is a repository. */
  static readonly git: Layer.Layer<DataStore, never, Environment | Sqlite> =
    Layer.effect(
      DataStore,
      Effect.gen(function* () {
        const env = yield* Environment
        const sqlite = yield* Sqlite
        const documents = folderDocuments(env)
        const pusher = yield* makePusher(env)

        return DataStore.of({
          ...documents,
          write: (path, content) =>
            documents
              .write(path, content)
              .pipe(Effect.tap(() => trackGitPath(path))),
          remove: (path) =>
            documents.remove(path).pipe(Effect.tap(() => trackGitPath(path))),
          transaction: (options, use) => {
            const paths = new Set<string>()
            return sqlite
              .writeScoped(
                () => paths,
                (db) => withGitPaths(pusher.openRepo, options, paths, use(db)),
              )
              .pipe(Effect.tap(() => pusher.kick))
          },
          transactionFiles: (options, body) =>
            Effect.gen(function* () {
              const paths = new Set<string>()
              const database = yield* env.path('database')
              const run = (db: Parameters<typeof body>[0]) =>
                withGitPaths(pusher.openRepo, options, paths, body(db))
              if (yield* Effect.sync(() => existsSync(database)))
                return yield* sqlite.writeScoped(() => paths, run)
              return yield* sqlite.exclusiveScoped(() => paths, run(null))
            }).pipe(Effect.tap(() => pusher.kick)),
          push: pusher.push,
          status: pusher.status,
          alertStatus: pusher.alertStatus,
        })
      }),
    )
}

/** The push queue now, for an edge that shows it (the admin's Operações
 * screen). */
export const pushStatus: Effect.Effect<PushStatus, never, DataStore> =
  Effect.gen(function* () {
    return yield* (yield* DataStore).status
  })

/** The in-memory push failure state for the admin banner, without running
 * git subprocesses. */
export const pushAlertStatus: Effect.Effect<PushStatus, never, DataStore> =
  Effect.gen(function* () {
    return yield* (yield* DataStore).alertStatus
  })

/** A push attempt now, after any one already running ("tentar de novo"). */
export const pushNow: Effect.Effect<PushStatus, never, DataStore> = Effect.gen(
  function* () {
    return yield* (yield* DataStore).push
  },
)

/** Whether the store answers a read (`/saude`, #483): how many documents
 * `people/` has. A missing folder answers 0; an unreadable users.sqlite
 * fails. */
export const storeAnswers: Effect.Effect<number, EngineError, DataStore> =
  Effect.gen(function* () {
    return (yield* (yield* DataStore).list('people')).length
  })

/** Scope a batch to one read. Never retain a document after the request. */
export const withMarkdown = <A, E, R>(
  folders: readonly string[],
  read: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    if (!store.markdown) return yield* read
    const files = yield* store.markdown(folders)
    return yield* Effect.provideService(read, DataStore, {
      ...store,
      list: (folder) =>
        folders.includes(folder)
          ? Effect.succeed(
              [...files.keys()].filter((path) => path.startsWith(folder + '/')),
            )
          : store.list(folder),
      read: (path) =>
        folders.some((folder) => path.startsWith(folder + '/')) &&
        (path.endsWith('.md') || path.endsWith('.deleted'))
          ? Effect.succeed(files.get(path) ?? null)
          : store.read(path),
    })
  })
