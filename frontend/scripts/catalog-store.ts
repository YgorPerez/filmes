// `pnpm catalog:store`: the private store on the VPS of the pinned files that
// a GitHub Actions runner cannot download again, or must not show (#4077): the
// plot vectors, the Wikidata, Wikipedia and TMDB dumps, and what the sources'
// cache has of the TMDB. From the repository root, with the access
// `db:publish` uses:
//
//   VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] \
//     pnpm catalog:store send [--database <version>] [--config <config>] [--dry-run]
//   … pnpm catalog:store fetch [--config <config>] [--dry-run]
//
// `send` puts there what the config's manifest (`catalog-versions.json`) pins
// and the VPS does not have, from this machine's catalog. The files become the
// manifest of the database `<version>`: the live one, or the one about to go up
// with `db:publish --version <version>`. It refuses when the disk would not
// keep room for the next database, and at the end deletes what neither the
// live database, nor the previous one, nor this one names.
//
// `fetch` brings what the config's manifest pins into this machine's catalog,
// and the sources' cache when the machine has none.
//
// Each file is checked against its SHA-256 on both sides, and one whose
// transfer was interrupted resumes when the command runs again. `--dry-run`
// asks the VPS and says what would happen, and touches nothing. The output has
// names and sizes, never the host, the key or what a file holds. What runs on
// the VPS is the plan (`catalog-store-plan.ts`).
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { dumpsOf } from './catalog-manifest.ts'
import {
  CACHE_NAME,
  checkFile,
  foldersScript,
  installScript,
  keepScript,
  linesOf,
  lookScript,
  roomProblem,
  sendLookScript,
  storedPath,
  type StoredFile,
} from './catalog-store-plan.ts'
import { type LocalPaths, localPaths, REPO } from './db-build.ts'
import { checkVersion, type VpsPaths, vpsPaths } from './deploy-plan.ts'
import { keyFile } from './ssh-key.ts'
import { type Target, type Vps, overSsh, targetFrom } from './vps.ts'

const USAGE =
  'Usage: VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] [VPS_SSH_KEY=…] pnpm catalog:store send [--database <version>] | fetch, then [--config <config>] [--dry-run]'

/** The dumps that go to the store. The others are public files (IMDb,
 * GroupLens) or come from the repository (the Tags do modelo). */
const PRIVATE = /^(embeddings\.|tmdb-|wikidata-|wikipedia-)/

/** What the update asks the TMDB for (`prefetchTmdbTitles` and
 * `prefetchTmdbExtras`), by the keys of `Tmdb.ts`: each film's titles, its
 * extras and its Saga. The rest of the cache stays: it has what people
 * searched for and their Notas previstas. */
const UPDATE_ANSWERS = `fonte = 'tmdb' AND (chave GLOB 'find-tt*'
  OR chave GLOB 'extras-[0-9]*' OR chave GLOB 'colecao-[0-9]*')`

function sha256Of(file: string) {
  const hash = createHash('sha256')
  const bytes = Buffer.allocUnsafe(1 << 20)
  const fd = openSync(file, 'r')
  try {
    for (;;) {
      const read = readSync(fd, bytes, 0, bytes.length, null)
      if (read === 0) return hash.digest('hex')
      hash.update(bytes.subarray(0, read))
    }
  } finally {
    closeSync(fd)
  }
}

const isWhole = (file: string, sha256: string) =>
  existsSync(file) && sha256Of(file) === sha256

const megabytes = (bytes: number) =>
  `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`

/** The files of the store that the manifest pins. */
function pinnedFiles(manifest: string): StoredFile[] {
  const files = Object.entries(dumpsOf(readFileSync(manifest, 'utf8')))
    .filter(([name]) => PRIVATE.test(name))
    .map(([name, { sha256, bytes }]) => ({ name, sha256, bytes }))
  files.forEach(checkFile)
  if (files.length === 0)
    throw new Error('The manifest pins nothing that goes to the store.')
  return files
}

/** Copies the update's answers from the sources' cache `from` to a new file,
 * always the same bytes for the same answers; null when it has none. */
function copyAnswers(from: string, to: string): StoredFile | null {
  if (!existsSync(from)) return null
  const source = new DatabaseSync(from, { readOnly: true })
  const copy = new DatabaseSync(to)
  try {
    const table = source
      .prepare("SELECT sql FROM sqlite_master WHERE name = 'respostas'")
      .get()
    if (table === undefined) return null
    copy.exec(`${String(table['sql'])}; BEGIN`)
    const add = copy.prepare('INSERT INTO respostas VALUES (?, ?, ?, ?, ?)')
    let answers = 0
    for (const row of source
      .prepare(
        `SELECT fonte, chave, corpo, obtido_em, expira_em FROM respostas
          WHERE ${UPDATE_ANSWERS} ORDER BY fonte, chave`,
      )
      .iterate()) {
      add.run(...Object.values(row))
      answers += 1
    }
    copy.exec('COMMIT')
    if (answers === 0) return null
  } finally {
    copy.close()
    source.close()
  }
  return { name: CACHE_NAME, sha256: sha256Of(to), bytes: statSync(to).size }
}

/** The values of each kind of line the VPS answered. */
function answersOf(output: string) {
  const lines = output.trim().split('\n')
  return (kind: string) =>
    lines
      .filter((line) => line.startsWith(`${kind} `))
      .map((line) => line.slice(kind.length + 1))
}

function numberOf(answers: ReturnType<typeof answersOf>, kind: string) {
  const [value = ''] = answers(kind)
  if (!/^\d+$/.test(value))
    throw new Error(`The VPS did not say its "${kind}" bytes.`)
  return Number(value)
}

type Run = {
  vps: () => Vps
  say: (line: string) => void
  local: Omit<LocalPaths, 'database'>
  paths: VpsPaths
  files: readonly StoredFile[]
  dryRun: boolean
}

const total = (sizes: number[]) => sizes.reduce((sum, size) => sum + size, 0)

/** Asks the VPS what it has of the files `all`, and stops when it pins others
 * for this database or has no room; the version and what it lacks. */
function lookBeforeSending(
  { files, paths }: Run,
  vps: Vps,
  asked: string | undefined,
  all: readonly StoredFile[],
) {
  const answers = answersOf(
    vps.run(sendLookScript({ version: asked, files: all, paths })),
  )
  const [version = ''] = answers('database')
  const pinned = answers('pinned')
  if (pinned.length > 0 && pinned.join('\n') !== linesOf(files))
    throw new Error(
      `The store already has another manifest for the database ${version}: pass --database with the version these files are for.`,
    )

  const stored = new Set(answers('stored'))
  const missing = all.filter(({ sha256 }) => !stored.has(sha256))
  const arrived = answers('part').map((part) => Number(part.split(' ')[1]))
  const problem = roomProblem({
    free: numberOf(answers, 'free'),
    pending: total(missing.map(({ bytes }) => bytes)) - total(arrived),
    incoming: numberOf(answers, 'incoming'),
  })
  if (problem) throw new Error(problem)
  return { version, missing }
}

/** Sends the files the store lacks, each from where `from` says it is. */
function sendMissing(
  { say, paths, dryRun }: Run,
  vps: Vps,
  missing: readonly StoredFile[],
  from: (file: StoredFile) => string,
) {
  if (missing.length > 0 && !dryRun) vps.run(foldersScript(missing, paths))
  for (const file of missing) {
    say(`${file.name} goes to the store (${megabytes(file.bytes)}).`)
    if (dryRun) continue
    vps.send(from(file), `${storedPath(file, paths)}.part`)
    vps.run(installScript(file, paths))
  }
}

/** Sends the files and, from `copy`, the sources' cache. */
function send(run: Run, asked: string | undefined, copy: string) {
  const { say, local, paths, files, dryRun } = run
  const at = ({ name, sha256 }: StoredFile) => join(local.catalog, sha256, name)
  for (const file of files)
    if (!isWhole(at(file), file.sha256))
      throw new Error(
        `${file.name} is not in this catalog as the manifest pins it: bring it with pnpm catalog:update, or with fetch.`,
      )
  const cache = copyAnswers(local.cache, copy)
  if (!cache) say("This machine's sources' cache has nothing for the store.")
  const all = cache ? [...files, cache] : files

  const vps = run.vps()
  const { version, missing } = lookBeforeSending(run, vps, asked, all)
  say(
    `${missing.length} of ${all.length} files go up, for the database ${version}.`,
  )
  sendMissing(run, vps, missing, (file) => (file === cache ? copy : at(file)))
  const kept = { version, files, cache: cache ?? undefined, dryRun, paths }
  const pruned = vps.run(keepScript(kept)).trim()
  if (pruned) say(pruned)
}

/** The sources' cache of the store, from its line. */
function storedCache(line: string | undefined): StoredFile | undefined {
  if (line === undefined) return undefined
  const [sha256 = '', bytes, name = ''] = line.split(' ')
  const cache = { name, sha256, bytes: Number(bytes) }
  checkFile(cache)
  return cache
}

/** Brings the files, and the sources' cache when this machine has none. */
function fetch({ vps: connection, say, local, paths, files, dryRun }: Run) {
  const vps = connection()
  const answers = answersOf(vps.run(lookScript(files, paths)))
  const stored = new Set(answers('stored'))
  const wanted = files
    .map((file) => ({
      file,
      to: join(local.catalog, file.sha256, file.name),
    }))
    .filter(({ file, to }) => !isWhole(to, file.sha256))
  const lacking = wanted.filter(({ file }) => !stored.has(file.sha256))
  if (lacking.length > 0)
    throw new Error(
      `The store does not have ${lacking.map(({ file }) => file.name).join(', ')} as the manifest pins it: send it from a machine that has it.`,
    )
  const cache = storedCache(answers('cache')[0])
  if (existsSync(local.cache))
    say("This machine's sources' cache stays as it is.")
  else if (cache) wanted.push({ file: cache, to: local.cache })
  else say("The store has no sources' cache.")

  say(`${wanted.length} files come down.`)
  for (const { file, to } of wanted) {
    say(`${file.name} comes from the store (${megabytes(file.bytes)}).`)
    if (dryRun) continue
    mkdirSync(dirname(to), { recursive: true })
    vps.receive(storedPath(file, paths), `${to}.part`)
    if (!isWhole(`${to}.part`, file.sha256)) {
      rmSync(`${to}.part`, { force: true })
      throw new Error(`${file.name} did not arrive whole: fetch it again.`)
    }
    renameSync(`${to}.part`, to)
  }
}

/** The words and the options of the command line. */
function argumentsOf(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        database: { type: 'string' },
        config: { type: 'string' },
        'dry-run': { type: 'boolean' },
      },
    })
  } catch (error) {
    // Which option it does not know.
    const why = error instanceof Error ? error.message : String(error)
    throw new Error(`${USAGE}\n${why}`)
  }
}

/** `send` or `fetch`, which is the only word there is. */
function modeOf([mode, ...extra]: readonly string[]) {
  if ((mode !== 'send' && mode !== 'fetch') || extra.length > 0)
    throw new Error(USAGE)
  return mode
}

function parseCommand(argv: readonly string[]) {
  const { positionals, values } = argumentsOf(argv)
  const mode = modeOf(positionals)
  const { database, config } = values
  if (database !== undefined) {
    if (database === '' || mode === 'fetch') throw new Error(USAGE)
    checkVersion(database)
  }
  return { mode, database, config, dryRun: values['dry-run'] ?? false }
}

/** Runs the command line. Whatever stops it throws, with a message for the
 * terminal. */
export function runCommand({
  argv,
  env,
  connect,
  say,
  local,
  paths = vpsPaths(),
}: {
  argv: readonly string[]
  env: Record<string, string | undefined>
  connect: (target: Target) => Vps
  say: (line: string) => void
  /** Where this machine keeps the catalog, its manifest and the cache. */
  local: Run['local']
  paths?: VpsPaths
}) {
  const { mode, database, dryRun } = parseCommand(argv)
  const target = targetFrom(env)
  if (typeof target === 'string') throw new Error(target)
  const files = pinnedFiles(local.versions)
  const run = { vps: () => connect(target), say, local, paths, files, dryRun }
  if (mode === 'fetch') fetch(run)
  else {
    const folder = mkdtempSync(join(tmpdir(), 'filmes-store-'))
    try {
      send(run, database, join(folder, CACHE_NAME))
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }
}

if (import.meta.main) {
  try {
    const argv = process.argv.slice(2)
    const { config } = parseCommand(argv)
    // pnpm runs the script from the root; a relative path is the caller's.
    const here = process.env.INIT_CWD ?? process.cwd()
    runCommand({
      argv,
      env: process.env,
      connect: (target) => overSsh({ ...target, key: keyFile(target.key) }),
      say: (line) => console.log(`[store] ${line}`),
      local: localPaths({
        config: resolve(here, config ?? join(REPO, 'config')),
        env: process.env,
      }),
    })
  } catch (error) {
    console.error(
      `[store] ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 1
  }
}
