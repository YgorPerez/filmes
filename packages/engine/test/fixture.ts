// The engine's test seam, the Vitest twin of the Python `tests/conftest.py`:
// each test gets its own copy of the fixture (filmes-dados in English, the
// config in English, the database Python built), and runs engine operations
// on it through `makeEngine`, the same edge the app and the MCP use.
//
//     test('...', async () => {
//       const fixture = useFixture()
//       const films = await fixture.ok(someOperation)
//       const outcome = await fixture.run(otherOperation, { FILMES_DADOS: undefined })
//     })
//
// The suite has one project per store (`vite.config.ts`, #465): `sqlite`
// (the documents in users.sqlite, as in production) runs every test, and
// `git` (filmes-dados as a folder) runs the store's own tests, or every
// test with `FILMES_TEST_STORES=all`. A test reads and writes the documents
// behind the engine's back with `fixture.docs`, which works on either; one
// about the folder or git itself goes in a file of the `git` project
// (`data-store-git.test.ts`), or is skipped on `sqlite`
// (`test.skipIf(onSqlite)`).

import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Effect } from 'effect'
import { aroundAll, onTestFinished } from 'vite-plus/test'
import {
  makeEngine,
  type EngineServices,
  type Outcome,
  type Run,
  type RunOptions,
  type Vars,
} from '../src/index.ts'
import { FIXTURE_ENV, FIXTURE_TODAY, ROOT } from './paths.ts'
import { tempFolder } from './temp-folder.ts'

export { FIXTURE_TODAY, ROOT }

/** The store this run of the suite is on (`FILMES_ENGINE_TEST_STORE`, set
 * by the project in `vite.config.ts`). */
const TEST_STORE: 'git' | 'sqlite' =
  process.env['FILMES_ENGINE_TEST_STORE'] === 'sqlite' ? 'sqlite' : 'git'

/** For `test.skipIf`: a test about filmes-dados as a folder or a git
 * repository, which the sqlite store does not have. */
export const onSqlite = TEST_STORE === 'sqlite'

/** The documents of the fixture's store, as the engine keeps them, keyed
 * by their path in filmes-dados (`people/bruno.md`). */
export interface Documents {
  /** The text; throws when there is none. */
  readonly read: (path: string) => string
  /** The bytes; throws when there is none. */
  readonly bytes: (path: string) => Buffer
  /** Whether the document, or any under the folder, is there. */
  readonly exists: (path: string) => boolean
  /** Every document under the folder, by its path, sorted. */
  readonly list: (folder: string) => string[]
  /** Writes the document whole. */
  readonly write: (path: string, content: string | Uint8Array) => void
  /** Deletes the document, or every one under the folder. */
  readonly remove: (path: string) => void
  /** What the store's `locate` gives for the path, as an error names it. */
  readonly located: (path: string) => string
}

/** One write the store recorded: a commit, or a row of `changes`. */
export interface Change {
  /** `Name <email>`. */
  readonly author: string
  readonly message: string
}

/** git in `cwd`, with none of the caller's `GIT_*` (a hook's `GIT_DIR`
 * would point at this repository). */
const gitIn = (cwd: string, ...args: string[]): string => {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env))
    if (!name.startsWith('GIT_')) env[name] = value
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...env,
      GIT_AUTHOR_NAME: 'Setup',
      GIT_AUTHOR_EMAIL: 'setup@example.org',
      GIT_COMMITTER_NAME: 'Setup',
      GIT_COMMITTER_EMAIL: 'setup@example.org',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
}

/** filmes-dados made a repository with one commit; its later commits. */
const gitChanges = (data: string) => {
  gitIn(data, 'init', '--quiet', '-b', 'master')
  gitIn(data, 'add', '--all')
  gitIn(data, 'commit', '--quiet', '-m', 'initial')
  const initial = gitIn(data, 'rev-parse', 'HEAD').trim()
  return (): Change[] =>
    gitIn(data, 'log', '--format=%an <%ae>%x00%s', `${initial}..HEAD`)
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [author = '', message = ''] = line.split('\0')
        return { author, message }
      })
}

/** The rows of `changes` written from now on. */
const sqliteChanges = (usersDb: string) => {
  const rows = () => {
    const db = new DatabaseSync(usersDb, { readOnly: true })
    try {
      return db
        .prepare(
          'SELECT id, author_name, author_email, message FROM changes ORDER BY id DESC',
        )
        .all()
    } finally {
      db.close()
    }
  }
  const after = Number(rows()[0]?.['id'] ?? 0)
  return (): Change[] =>
    rows()
      .filter((row) => Number(row['id']) > after)
      .map((row) => ({
        author: `${String(row['author_name'])} <${String(row['author_email'])}>`,
        message: String(row['message']),
      }))
}

const folderDocuments = (data: string): Documents => {
  const walk = (folder: string): string[] => {
    const start = join(data, folder)
    if (!existsSync(start)) return []
    if (!statSync(start).isDirectory()) return [folder]
    return readdirSync(start)
      .sort()
      .flatMap((name) => walk(folder === '' ? name : `${folder}/${name}`))
  }
  return {
    read: (path) => readFileSync(join(data, path), 'utf8'),
    bytes: (path) => readFileSync(join(data, path)),
    exists: (path) => existsSync(join(data, path)),
    list: (folder) => walk(folder),
    write: (path, content) => {
      mkdirSync(dirname(join(data, path)), { recursive: true })
      writeFileSync(join(data, path), content)
    },
    remove: (path) =>
      rmSync(join(data, path), { recursive: true, force: true }),
    located: (path) => (path === '' ? data : join(data, path)),
  }
}

const sqliteDocuments = (usersDb: string): Documents => {
  const withDb = <A>(query: (db: DatabaseSync) => A): A => {
    const db = new DatabaseSync(usersDb, { timeout: 5000 })
    try {
      return query(db)
    } finally {
      db.close()
    }
  }
  const under = (path: string) =>
    withDb((db) =>
      db
        .prepare(
          'SELECT path FROM documents WHERE path = ? OR (path > ? AND path < ?) ORDER BY path',
        )
        .all(path, `${path}/`, `${path}0`)
        .map((row) => String(row['path'])),
    )
  const bytes = (path: string) =>
    withDb((db) => {
      const row = db
        .prepare('SELECT body FROM documents WHERE path = ?')
        .get(path)
      if (row === undefined) throw new Error(`no document at ${path}`)
      return Buffer.from(row['body'] as Uint8Array)
    })
  return {
    read: (path) => bytes(path).toString('utf8'),
    bytes,
    exists: (path) => under(path).length > 0,
    list: (folder) =>
      folder === ''
        ? withDb((db) =>
            db
              .prepare('SELECT path FROM documents ORDER BY path')
              .all()
              .map((row) => String(row['path'])),
          )
        : under(folder).filter((path) => path !== folder),
    write: (path, content) =>
      withDb((db) =>
        db
          .prepare(
            "INSERT INTO documents (path, body, updated_at) VALUES (?, ?, '2026-11-20T00:00:00.000Z') ON CONFLICT (path) DO UPDATE SET body = excluded.body",
          )
          .run(
            path,
            typeof content === 'string'
              ? Buffer.from(content, 'utf8')
              : content,
          ),
      ),
    remove: (path) =>
      withDb((db) =>
        db
          .prepare(
            'DELETE FROM documents WHERE path = ? OR (path > ? AND path < ?)',
          )
          .run(path, `${path}/`, `${path}0`),
      ),
    located: (path) => (path === '' ? usersDb : path),
  }
}

export interface Fixture {
  /** The test's own folder, removed when the test ends. */
  readonly root: string
  /** filmes-dados (English keys), writable. */
  readonly data: string
  /** The derived database, writable. */
  readonly database: string
  /** The config folder (English TOML). */
  readonly config: string
  /** users.sqlite, the sqlite store's documents. */
  readonly usersDb: string
  /** The documents of the store this run is on. */
  readonly docs: Documents
  /** Starts recording the writes (on git, makes filmes-dados a repository
   * with one commit); the function gives those since, newest first. */
  readonly trackChanges: () => () => Change[]
  /** The variables of an engine over this copy. */
  readonly vars: Vars
  /** Runs `effect` over this copy. `vars` add to or, with
   * `undefined`, remove from `fixture.vars`; `options.owner` is the
   * logged-in Pessoa, as the app and the MCP pass her. */
  readonly run: <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    vars?: Vars,
    options?: RunOptions,
  ) => Promise<Outcome<A>>
  /** `run`, and the value; a failure throws with the error output. */
  readonly ok: <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    vars?: Vars,
    options?: RunOptions,
  ) => Promise<A>
}

/** The users.sqlite the engine of `fixture.vars` reads: with the documents on
 * the sqlite store, beside the database on the git one. */
export const engineUsersDb = (fixture: Fixture) =>
  onSqlite ? fixture.usersDb : join(fixture.root, 'filmes-users.sqlite')

/** A copy of the built fixture for the current test. */
export function useFixture(): Fixture {
  return copyFixture(onTestFinished)
}

/** Share the prepared state and default engine across a read-only suite. */
export function suiteFixture<A>(
  prepare: (fixture: Fixture) => A | Promise<A>,
): () => A {
  let prepared: A
  aroundAll(async (suite) => {
    const cleanup: (() => void | Promise<void>)[] = []
    try {
      prepared = await prepare(
        copyFixture((dispose) => cleanup.unshift(dispose), true),
      )
      await suite()
    } finally {
      for (const dispose of cleanup) await dispose()
    }
  })
  return () => prepared
}

/** The paths of a fixture copy and the variables that point at them. */
const fixtureVars = (root: string) => {
  const data = join(root, 'data')
  const database = join(root, 'filmes.sqlite')
  const config = join(root, 'config')
  const usersDb = join(root, 'users.sqlite')
  const vars: Vars = {
    ...(onSqlite && {
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: usersDb,
    }),
    FILMES_CONFIG: config,
    FILMES_DADOS: data,
    FILMES_CATALOGO: join(ROOT, 'tests/fixture/catalogo'),
    FILMES_BANCO: database,
    FILMES_HOJE: FIXTURE_TODAY,
    // This public source needs no key. Tests with recordings or a fake Fetch opt in.
    FILMES_CONNECTIONS_OFF: 'anilist',
    // A local.toml that does not exist: the machine's never reaches a test.
    FILMES_LOCAL: join(root, 'no-local.toml'),
  }
  return { data, database, config, usersDb, vars }
}

function copyFixture(
  onCleanup: (dispose: () => void | Promise<void>) => void,
  shareEngine = false,
): Fixture {
  const built = process.env[FIXTURE_ENV]
  if (!built)
    throw new Error(`${FIXTURE_ENV} is not set: is test/global-setup.ts on?`)
  const root = tempFolder('filmes-engine-test', onCleanup)
  cpSync(built, root, { recursive: true })

  const { data, database, config, usersDb, vars } = fixtureVars(root)

  const sharedEngine = shareEngine ? makeEngine(vars) : undefined
  if (sharedEngine !== undefined) onCleanup(() => sharedEngine.dispose())

  const run: Fixture['run'] = async (effect, extra, options) => {
    if (sharedEngine !== undefined && extra === undefined)
      return sharedEngine.run(effect, options)
    const engine = makeEngine({ ...vars, ...extra })
    try {
      return await engine.run(effect, options)
    } finally {
      await engine.dispose()
    }
  }
  const ok: Fixture['ok'] = async (effect, extra, options) => {
    const outcome = await run(effect, extra, options)
    if (outcome.exitCode !== 0)
      throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
    return outcome.output
  }
  const docs =
    TEST_STORE === 'sqlite' ? sqliteDocuments(usersDb) : folderDocuments(data)
  const trackChanges = () =>
    TEST_STORE === 'sqlite' ? sqliteChanges(usersDb) : gitChanges(data)
  return {
    root,
    data,
    database,
    config,
    usersDb,
    docs,
    trackChanges,
    vars,
    run,
    ok,
  }
}

/** A document's path from its parts: `doc('sessions', 'x.md')`. */
export const doc = (...parts: string[]): string => parts.join('/')
