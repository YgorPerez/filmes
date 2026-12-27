// `pnpm db:publish --build`: the derived SQLite, built on the Owner's PC
// (Windows) by the engine's `rebuild` (map #72). The build reads filmes-dados and the
// config where they are (`FILMES_DADOS`, `FILMES_CONFIG`), both in English
// keys (ADR 0002), and only reads them.
//
// The rest of the build's environment is the caller's: the dumps
// (`FILMES_CATALOGO`, or the catalog path of the config's `local.toml`),
// `FILMES_HOJE`... Only the names of `ENGINE_ENV` go: the caller has the
// deploy's keys, and the engine has code that merged with nobody reading it
// (#2923).
//
// Runs on plain `node`, which reads TypeScript by itself.

import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** The repository root, where the build runs. */
export const REPO = resolve(import.meta.dirname, '../..')

/** What a process gave back. */
export interface Ran {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

/** Runs a command in `cwd` with exactly `env`. */
export type Runner = (
  command: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string | undefined> },
) => Ran

export const spawnRunner: Runner = (command, args, { cwd, env }) => {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' })
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? result.error?.message ?? '',
  }
}

/** What the engine answered: the last line. Its log may come before. */
const answerOf = ({ stdout }: Ran): unknown =>
  JSON.parse(stdout.trim().split('\n').at(-1) ?? '')

/** The engine's error, from its `{"error": {...}}` output when it gave
 * one. */
function engineError(ran: Ran) {
  const { status, stdout, stderr } = ran
  try {
    const { error } = answerOf(ran) as {
      error?: { code: string; message: string }
    }
    if (error) return `${error.code}: ${error.message}`
  } catch {
    // Not JSON: the process never started, or crashed before printing.
  }
  return `exit ${status ?? 'signal'}\n${stdout}${stderr}`.trim()
}

/** All that a process of the engine gets of the caller's environment. A new
 * name goes here only when the engine reads it, and never a key. On Windows,
 * Node adds by itself what a process needs there (`SYSTEMROOT`, `TEMP`,
 * `USERPROFILE`, `PATH`). */
const ENGINE_ENV = [
  'HOME',
  'PATH',
  'TMPDIR',
  'TZ',
  'XDG_DATA_HOME',
  'FILMES_BANCO',
  'FILMES_CACHE',
  'FILMES_CATALOGO',
  'FILMES_DADOS',
  'FILMES_DATA_STORE',
  'FILMES_HOJE',
  'FILMES_LOCAL',
  'FILMES_PESOS',
  'FILMES_RESULT_CACHE_MB',
  'FILMES_SQLITE_MMAP_MB',
  'FILMES_USERS_DB',
  'FILMES_VERSOES',
]

const engineEnv = (env: Record<string, string | undefined>) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => ENGINE_ENV.includes(name)),
  )

/** Where this machine keeps the database, the pinned dumps, their manifest
 * and the sources' cache. */
export type LocalPaths = {
  database: string
  catalog: string
  versions: string
  cache: string
}

/** This machine's paths, as the engine resolves them with the config folder
 * `config`. */
export function localPaths({
  config,
  env,
  run = spawnRunner,
}: {
  config: string
  env: Record<string, string | undefined>
  run?: Runner
}): LocalPaths {
  const result = run(
    process.execPath,
    [join(import.meta.dirname, 'db-path.ts')],
    {
      cwd: process.cwd(),
      env: { ...engineEnv(env), FILMES_CONFIG: resolve(config) },
    },
  )
  if (result.status !== 0)
    throw new Error(
      `the engine could not say where its files are: ${engineError(result)}`,
    )
  const { database, catalog, versions, cache } = answerOf(result) as LocalPaths
  return {
    database: resolve(database),
    catalog: resolve(catalog),
    versions: resolve(versions),
    cache: resolve(cache),
  }
}

/** The engine's `rebuild` as a process. */
const REBUILD_SCRIPT = join(import.meta.dirname, 'db-rebuild.ts')

/** Builds even when the manifest lacks a group of dumps the engine loads. */
export const ALLOW_MISSING_DUMPS = '--allow-missing-dumps'

/** Builds `database` from the filmes-dados checkout `data` and the config
 * folder `config`. Throws, with the engine's error, when the rebuild
 * fails or the manifest lacks dumps, unless `allowMissingDumps`. */
export function buildDatabase({
  data,
  config,
  database,
  env,
  allowMissingDumps = false,
  run = spawnRunner,
}: {
  data: string
  config: string
  database: string
  env: Record<string, string | undefined>
  allowMissingDumps?: boolean
  run?: Runner
}): void {
  const flags = allowMissingDumps ? [ALLOW_MISSING_DUMPS] : []
  const result = run(process.execPath, [REBUILD_SCRIPT, ...flags], {
    cwd: REPO,
    env: {
      ...engineEnv(env),
      FILMES_DADOS: resolve(data),
      FILMES_CONFIG: resolve(config),
      FILMES_BANCO: database,
    },
  })
  if (result.status !== 0)
    throw new Error(
      `the engine could not build the database: ${engineError(result)}`,
    )
}

/** What `git -C cwd <args>` printed, trimmed, or null when it failed. */
function git(cwd: string, ...args: string[]): string | null {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : null
}

/** The commit the code is at: its image goes live with the database it
 * builds (#258). */
export function headOf(repo: string = REPO): string {
  const head = git(repo, 'rev-parse', 'HEAD')
  if (head === null) throw new Error(`${repo} is not a git checkout.`)
  return head
}

/** Refuses a filmes-dados checkout with changes or behind its remote: the
 * VPS writes to filmes-dados (ADR 0005), and a build from an old copy would
 * publish a database without what it wrote (#258). On Windows, git may have
 * changed the line ends of the documents, which the VPS never sees: that
 * checkout is refused too. A folder that is not a checkout of its own, such as
 * a test's copy, is built as it is. */
export function checkDataCheckout(
  data: string,
  say: (line: string) => void,
): void {
  const top = git(data, 'rev-parse', '--show-toplevel')
  // `native` gives a path one spelling on Windows: its drive letter, its case
  // and its short names.
  if (top === null || realpathSync.native(top) !== realpathSync.native(data)) {
    say(`${data} is not a git checkout of its own: built as it is`)
    return
  }
  if (git(data, 'fetch', '--quiet') === null)
    throw new Error(
      `git fetch failed in ${data}: it cannot tell whether the copy is behind.`,
    )
  if (git(data, 'status', '--porcelain'))
    throw new Error(
      `${data} has uncommitted changes: commit or discard them, then build.`,
    )
  if (git(data, 'ls-files', '--eol')?.includes('w/crlf'))
    throw new Error(
      `${data} has CRLF line ends: clone it again with git clone -c core.autocrlf=false, then build.`,
    )
  const behind = git(data, 'rev-list', '--count', 'HEAD..@{upstream}')
  if (behind === null)
    throw new Error(`${data} has no upstream branch to compare with.`)
  if (Number(behind) > 0)
    throw new Error(
      `${data} is ${behind} commits behind its remote: git -C ${data} pull, then build.`,
    )
}
