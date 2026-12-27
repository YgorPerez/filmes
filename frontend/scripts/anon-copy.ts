// `pnpm anon:copy` (#1005): an anonymized copy of the production data on
// this machine, for the persona tests, and the app on it with the fake
// Google of the e2e. From the repository root, with the access `db:pull`
// uses:
//
//   VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] \
//     pnpm anon:copy [--dir <folder>] [--no-start] [--port 3500]
//   pnpm anon:copy --start [--dir <folder>] [--port 3500]
//   pnpm anon:copy --clean [--dir <folder>]
//   pnpm anon:copy --from <folder> [--dir <folder>] [--no-start]
//
// It pulls the live database (`db:pull`'s probe and rsync) and a snapshot
// of users.sqlite (`usersSnapshotScript`) into `<folder>/raw`, never
// auth.sqlite; turns them into `<folder>/filmes.sqlite` and
// `<folder>/users.sqlite` with every Pessoa made up (`anonymize.ts`); reads
// the copy back and keeps it only when no original name, slug or e-mail is
// left; and deletes `raw/` whatever happens. `--from` takes a folder with a
// `filmes.sqlite` and a `users.sqlite` instead of the VPS (a copy of the
// test fixture), and leaves them as they are.
//
// Then the app's build serves the copy on `http://localhost:<port>`, with
// the fake Google (`e2e/fake-google.ts`) on the next port: log in as
// `dono-1@example.test` and on. No source key, Trakt client, VAPID key or
// data remote reaches it, and the machine's `local.toml` is not read, so
// nothing leaves the machine. Ctrl+C stops both. `--start` serves a copy
// made before; `--clean` deletes the folder.
//
// The folder is `filmes-anon-copy` in the system's temp folder unless
// `--dir` says otherwise, and never inside the repository. The output says
// counts and the made-up e-mails' pattern, never a name.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  allDocuments,
  makeEngine,
  SCHEMA_VERSION,
  type StoredDocument,
  writeDocuments,
} from '@filmes/engine'
import {
  Anonymizer,
  anonymizeDatabase,
  collectImportIdentities,
  collectPerson,
  documentLeftovers,
  FreeText,
  Identities,
  personTables,
  rowLeftovers,
} from './anonymize.ts'
import { REPO } from './db-build.ts'
import { runCommand as pullDatabase } from './db-pull.ts'
import {
  dropUsersSnapshotScript,
  usersSnapshotScript,
  vpsPaths,
} from './deploy-plan.ts'
import { keyFile } from './ssh-key.ts'
import { overSsh, targetFrom, type Target, type Vps } from './vps.ts'

const USAGE = [
  'Usage: VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] pnpm anon:copy [--dir <folder>] [--no-start] [--port <port>]',
  '       pnpm anon:copy --from <folder> [--dir <folder>] [--no-start] [--port <port>]',
  '       pnpm anon:copy --start [--dir <folder>] [--port <port>]',
  '       pnpm anon:copy --clean [--dir <folder>]',
].join('\n')

/** The file that marks a folder as a copy, with its counts. */
const MARK = 'anon-copy.json'

/** The tables users.sqlite may have; another one stops the copy, which
 * would not know whether it names someone. */
const USERS_TABLES = new Set([
  'documents',
  'changes',
  'accounts',
  'person_access',
  'claim_links',
  'erasures',
  'household_debrid',
  'household_deepl',
  'household_opensubtitles',
  'household_access',
  'household_passwords',
  'household_links',
  'household_playback', // Which Casas an admin let play (#2610).
  'platform_keys', // The Chaves do Finder (#3448): never copied.
  'household_platform_key',
  'platform_key_requests', // Which Casas asked for them, and when (#4022): never copied.
  'proven_tv_kinds', // The kinds of TV that played a title whole (#4028): no one's, and never copied.
  'platform_key_opens', // What each Casa opened (#3452) and checked (#3456) through them: never copied.
  'edit_receipts', // A private retry answer never belongs in an anonymous copy.
  'profile_pins',
  'profile_pin_attempts', // The wrong PINs of a profile (#3675): never copied.
  'catalog_additions', // The Títulos acrescentados: titles, no one (ADR 0018).
  'schema_migrations',
])

export interface CopyCounts {
  readonly people: number
  readonly owners: number
  readonly accounts: number
  readonly documents: number
  readonly dropped: number
  readonly texts: number
  readonly rows: number
}

const engineOver = (usersDb: string, env: Record<string, string | undefined>) =>
  makeEngine({
    FILMES_CONFIG: join(REPO, 'config'),
    ...env,
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: usersDb,
    // No derived database: these runs read and write users.sqlite alone.
    FILMES_BANCO: `${usersDb}.no-database`,
    FILMES_MAINTENANCE: undefined,
  })

async function runEngine<A>(
  usersDb: string,
  env: Record<string, string | undefined>,
  effect: Parameters<ReturnType<typeof makeEngine>['run']>[0],
): Promise<A> {
  const engine = engineOver(usersDb, env)
  try {
    const outcome = await engine.run(effect)
    if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
    return outcome.output as A
  } finally {
    await engine.dispose()
  }
}

const rowsOf = (db: DatabaseSync, table: string) =>
  db.prepare(`SELECT * FROM "${table}"`).all()

/** Turns `raw/filmes.sqlite` and `raw/users.sqlite` (the copy's own, which
 * it changes) into the anonymized pair in `out`. Throws, keeping nothing,
 * when the copy still names someone. */
export async function makeCopy(options: {
  raw: { database: string; usersDb: string }
  out: string
  env?: Record<string, string | undefined>
}): Promise<CopyCounts> {
  try {
    return await copy(options)
  } catch (error) {
    for (const name of ['users.sqlite', 'filmes.sqlite'])
      for (const suffix of ['', '-wal', '-shm'])
        rmSync(join(options.out, name + suffix), { force: true })
    throw error
  }
}

async function copy({
  raw,
  out,
  env = {},
}: {
  raw: { database: string; usersDb: string }
  out: string
  env?: Record<string, string | undefined>
}): Promise<CopyCounts> {
  const usersDb = join(out, 'users.sqlite')
  const database = join(out, 'filmes.sqlite')
  // Every document, through the store.
  const documents = await runEngine<StoredDocument[]>(
    raw.usersDb,
    env,
    allDocuments,
  )
  const source = new DatabaseSync(raw.usersDb, { readOnly: true })
  let accounts: Record<string, unknown>[]
  let access: Record<string, unknown>[]
  let additions: Record<string, unknown>[]
  try {
    const tables = source
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map((row) => String(row['name']))
    const unknown = tables.filter((name) => !USERS_TABLES.has(name))
    if (unknown.length > 0)
      throw new Error(
        `users.sqlite has ${unknown.length} table(s) this copy does not know: update anonymize.ts before copying it.`,
      )
    accounts = tables.includes('accounts') ? rowsOf(source, 'accounts') : []
    access = tables.includes('person_access')
      ? rowsOf(source, 'person_access')
      : []
    additions = tables.includes('catalog_additions')
      ? rowsOf(source, 'catalog_additions')
      : []
  } finally {
    source.close()
  }

  // Who everyone is.
  const identities = new Identities()
  const owners = new Set<string>()
  const decode = (body: Uint8Array) => new TextDecoder().decode(body)
  const people = documents.filter(
    (d) => d.path.startsWith('people/') && d.path.endsWith('.md'),
  )
  for (const person of people) {
    const text = decode(person.body)
    collectPerson(identities, person.path, text)
    if (/^owner: true$/mu.test(text))
      owners.add(person.path.slice('people/'.length, -'.md'.length))
  }
  for (const account of accounts)
    identities.addEmail(
      String(account['email']),
      owners.has(String(account['person'])),
    )
  for (const document of documents)
    if (document.path.startsWith('imports/'))
      collectImportIdentities(identities, document.path, document.body)
  const sealed = identities.seal()
  const anonymizer = new Anonymizer(identities, new FreeText())

  // The documents and the Contas, into a new users.sqlite.
  const kept = documents
    .map((document) => anonymizer.document(document))
    .filter((document) => document !== null)
  await runEngine(usersDb, env, writeDocuments(kept, 'anon copy'))
  const target = new DatabaseSync(usersDb)
  try {
    const columns = Object.keys(accounts[0] ?? {})
    const insert =
      columns.length === 0
        ? null
        : target.prepare(
            `INSERT INTO accounts (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          )
    for (const account of accounts) {
      const email = identities.email(String(account['email']))
      const values = columns.map((column) =>
        column === 'email' || column === 'google_sub'
          ? email
          : column === 'person'
            ? identities.replace(String(account[column]))
            : account[column],
      )
      insert?.run(...(values as never[]))
    }
    const grant = target.prepare(
      'INSERT INTO person_access (person, account, role) VALUES (?, ?, ?)',
    )
    for (const row of access)
      grant.run(
        identities.replace(String(row['person'])),
        row['account'] as never,
        row['role'] as never,
      )
    // The list of the Títulos acrescentados names no one: it comes as it is,
    // every column the source has.
    for (const row of additions) {
      const columns = Object.keys(row)
      target
        .prepare(
          `INSERT INTO catalog_additions (${columns.join(', ')})
           VALUES (${columns.map(() => '?').join(', ')})`,
        )
        .run(...columns.map((column) => row[column] as never))
    }
    target.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    target.close()
  }

  // The Pessoas' rows of the database, then a fresh file without the old
  // pages.
  const db = new DatabaseSync(raw.database)
  let rows: number
  try {
    rows = anonymizeDatabase(db, anonymizer)
    db.prepare('VACUUM INTO ?').run(database)
  } finally {
    db.close()
  }

  // Read it all back.
  const left = countLeftovers(identities, out)
  if (left > 0) {
    rmSync(usersDb, { force: true })
    rmSync(database, { force: true })
    throw new Error(
      `The copy still had ${left} original names, slugs or e-mails; nothing was kept. Teach anonymize.ts where they were before copying again.`,
    )
  }
  return {
    people: people.length,
    owners: sealed.owners,
    accounts: accounts.length,
    documents: kept.length,
    dropped: documents.length - kept.length,
    texts: anonymizer.free.count,
    rows,
  }
}

/** Every original word or e-mail the copy in `out` still has. */
function countLeftovers(identities: Identities, out: string) {
  let left = 0
  const users = new DatabaseSync(join(out, 'users.sqlite'), { readOnly: true })
  try {
    for (const row of users
      .prepare('SELECT path, body FROM documents')
      .iterate())
      left += documentLeftovers(
        identities,
        String(row['path']),
        row['body'] as Uint8Array,
      )
    left += rowLeftovers(users, identities, [
      'accounts',
      'person_access',
      'changes',
    ])
  } finally {
    users.close()
  }
  const db = new DatabaseSync(join(out, 'filmes.sqlite'), { readOnly: true })
  try {
    left += rowLeftovers(
      db,
      identities,
      personTables(db).map((table) => table.name),
    )
  } finally {
    db.close()
  }
  return left
}

/** The schema stamped in a SQLite file's header: the 4 bytes at 60, read
 * alone, since the live database is past what one read can hold (2 GiB). */
function stampOf(file: string) {
  const header = Buffer.alloc(4)
  const fd = openSync(file, 'r')
  try {
    readSync(fd, header, 0, 4, 60)
  } finally {
    closeSync(fd)
  }
  return header.readUInt32BE(0)
}

/** Brings the live database and a snapshot of users.sqlite into `raw`. */
function pullRaw({
  vps,
  env,
  raw,
  say,
  schema = SCHEMA_VERSION,
  paths = vpsPaths(),
}: {
  vps: Vps
  env: Record<string, string | undefined>
  raw: string
  say: (line: string) => void
  schema?: number
  paths?: ReturnType<typeof vpsPaths>
}) {
  mkdirSync(raw, { recursive: true })
  pullDatabase({
    argv: [],
    env,
    connect: () => vps,
    say,
    database: join(raw, 'filmes.sqlite'),
    schema,
    paths,
  })
  const snapshot =
    vps.run(usersSnapshotScript(paths)).trim().split('\n').at(-1) ?? ''
  try {
    vps.receive(snapshot, join(raw, 'users.sqlite'))
  } finally {
    vps.run(dropUsersSnapshotScript(paths))
  }
  say('users.sqlite pulled.')
}

/** Refuses a folder inside the repository: the copy never goes there. */
function copyFolder(dir: string | undefined) {
  const folder = resolve(dir ?? join(tmpdir(), 'filmes-anon-copy'))
  const inside = relative(REPO, folder)
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside)))
    throw new Error(
      `${folder} is inside the repository: the copy lives outside it.`,
    )
  return folder
}

/** The environment of the app on the copy: this machine's, without any
 * variable that could point it at real data, a key or a remote. */
export function appEnv(
  env: Record<string, string | undefined>,
  out: string,
  port: number,
): Record<string, string | undefined> {
  const clean = Object.fromEntries(
    Object.entries(env).filter(
      ([name]) =>
        !/^(FILMES_|VPS_|GOOGLE_|APP_ORIGIN$|AUTH_DATABASE_PATH$|DATA_REPO_PATH$|PORT$)/u.test(
          name,
        ),
    ),
  )
  return {
    ...clean,
    APP_ORIGIN: `http://localhost:${port}`,
    GOOGLE_CLIENT_ID: 'anon-copy',
    GOOGLE_CLIENT_SECRET: 'anon-copy',
    GOOGLE_STUB_ORIGIN: `http://localhost:${port + 1}`,
    AUTH_DATABASE_PATH: join(out, 'auth.sqlite'),
    DATA_REPO_PATH: join(out, 'no-data'),
    FILMES_CONFIG: join(REPO, 'config'),
    FILMES_LOCAL: join(out, 'no-local.toml'),
    FILMES_DATABASE: join(out, 'filmes.sqlite'),
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: join(out, 'users.sqlite'),
    FILMES_CACHE: join(out, 'cache.sqlite'),
    PORT: String(port),
  }
}

/** The app's build with `env` and the fake Google on the next port, until
 * Ctrl+C or `stop`. */
export function startApp(
  port: number,
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
) {
  const server = join(REPO, 'frontend', '.output', 'server', 'index.mjs')
  if (!existsSync(server)) {
    say('No build of the app yet: building it.')
    const built = spawnSync('pnpm', ['--filter', 'frontend', 'build'], {
      cwd: REPO,
      // Standard output is the caller's.
      stdio: ['inherit', 2, 'inherit'],
      shell: process.platform === 'win32',
    })
    if (built.status !== 0) throw new Error('pnpm build failed.')
  }
  // Each ends with this script, even one that is killed (#2886).
  const start = (script: string, own: NodeJS.ProcessEnv) =>
    spawn(
      process.execPath,
      [
        '--import',
        pathToFileURL(join(REPO, 'frontend', 'e2e', 'end-with-parent.ts')).href,
        script,
      ],
      { env: own, stdio: ['pipe', 2, 'inherit'] },
    )
  const children: ChildProcess[] = [
    start(join(REPO, 'frontend', 'e2e', 'fake-google.ts'), {
      ...process.env,
      PORT: String(port + 1),
    }),
    start(server, env),
  ]
  const stop = () => {
    for (const child of children) child.kill()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  for (const child of children) child.once('exit', stop)
  return stop
}

/** The app on the copy. */
function serve(
  out: string,
  port: number,
  counts: CopyCounts,
  say: (line: string) => void,
) {
  startApp(port, appEnv(process.env, out, port), say)
  const logins = [
    counts.owners > 0 &&
      `dono-1@example.test … dono-${counts.owners}@example.test (Donos)`,
    counts.accounts > counts.owners &&
      `conta-1@example.test and on (the other Contas)`,
  ].filter(Boolean)
  say(
    `The app is on http://localhost:${port}; log in with the fake Google as ${logins.join(' or ') || 'any e-mail'}. Ctrl+C stops it.`,
  )
}

function parseCommand(argv: readonly string[]) {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        dir: { type: 'string' },
        from: { type: 'string' },
        port: { type: 'string' },
        start: { type: 'boolean' },
        'no-start': { type: 'boolean' },
        clean: { type: 'boolean' },
      },
    })
    const port = Number(values.port ?? '3500')
    if (!Number.isInteger(port) || port < 1024 || port > 65_000)
      throw new Error('port')
    return { ...values, port }
  } catch {
    throw new Error(USAGE)
  }
}

const sayCounts = (counts: CopyCounts) =>
  `The copy has ${counts.people} Pessoas (${counts.owners} Donos), ${counts.accounts} Contas and ${counts.documents} documents (${counts.dropped} left out); ${counts.texts} texts and ${counts.rows} rows of the database were rewritten.`

/** `anon:copy` as the command line asks. */
export async function runAnonCopy({
  argv,
  env,
  connect,
  say,
}: {
  argv: readonly string[]
  env: Record<string, string | undefined>
  connect: (target: Target) => Vps
  say: (line: string) => void
}): Promise<{
  out: string
  counts: CopyCounts | null
  serve: boolean
  port: number
}> {
  const command = parseCommand(argv)
  const out = copyFolder(command.dir)
  if (command.clean) {
    if (
      existsSync(out) &&
      !existsSync(join(out, MARK)) &&
      !existsSync(join(out, 'raw'))
    )
      throw new Error(`${out} is not a copy of anon:copy; it was left alone.`)
    rmSync(out, { recursive: true, force: true })
    say(`Deleted ${out}.`)
    return { out, counts: null, serve: false, port: command.port }
  }
  if (command.start) {
    if (!existsSync(join(out, MARK)))
      throw new Error(`${out} has no copy: run pnpm anon:copy first.`)
    const counts = JSON.parse(
      readFileSync(join(out, MARK), 'utf8'),
    ) as CopyCounts
    return { out, counts, serve: true, port: command.port }
  }
  if (existsSync(join(out, MARK)) || existsSync(join(out, 'raw')))
    throw new Error(
      `${out} already has a copy: pnpm anon:copy --clean first, or --start to serve it.`,
    )
  const raw = join(out, 'raw')
  mkdirSync(raw, { recursive: true })
  try {
    if (command.from !== undefined) {
      copyFileSync(
        join(command.from, 'filmes.sqlite'),
        join(raw, 'filmes.sqlite'),
      )
      copyFileSync(
        join(command.from, 'users.sqlite'),
        join(raw, 'users.sqlite'),
      )
    } else {
      const target = targetFrom(env)
      if (typeof target === 'string') throw new Error(target)
      pullRaw({ vps: connect(target), env, raw, say })
    }
    if (stampOf(join(raw, 'filmes.sqlite')) !== SCHEMA_VERSION)
      throw new Error(
        `The database has another schema than this checkout's engine (${SCHEMA_VERSION}).`,
      )
    const counts = await makeCopy({
      raw: {
        database: join(raw, 'filmes.sqlite'),
        usersDb: join(raw, 'users.sqlite'),
      },
      out,
      env: { FILMES_LOCAL: join(out, 'no-local.toml') },
    })
    writeFileSync(join(out, MARK), `${JSON.stringify(counts, null, 2)}\n`)
    say(sayCounts(counts))
    return { out, counts, serve: !command['no-start'], port: command.port }
  } finally {
    rmSync(raw, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const say = (line: string) => console.log(`[anon] ${line}`)
  try {
    const done = await runAnonCopy({
      argv: process.argv.slice(2),
      env: process.env,
      connect: (target) => overSsh({ ...target, key: keyFile(target.key) }),
      say,
    })
    if (done.serve && done.counts !== null)
      serve(done.out, done.port, done.counts, say)
  } catch (error) {
    console.error(
      `[anon] ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 1
  }
}
