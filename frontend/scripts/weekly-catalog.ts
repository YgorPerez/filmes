// The first job of the weekly update of the Catálogo (spec #4075): it fetches
// the private store from the VPS, updates the dumps, builds the database at
// the live image's commit, checks it against the live one and reports. A dry
// run ends there (#4079). With `PUBLISH=true` it then sends the private files
// and the database to the VPS, where nothing opens it yet, and leaves the plan
// in the job's outputs for `weekly-publish.ts`, which puts it live (#4080).
// `.github/workflows/weekly-catalog.yml` runs it from the repository's root:
//
//   [PUBLISH=true] VPS_HOST=… [VPS_USER=root] [VPS_PORT=22] VPS_SSH_KEY=… \
//   FILMES_DATA_REMOTE=… FILMES_DATA_DEPLOY_KEY=… FILMES_TMDB_CHAVE=… \
//     node frontend/scripts/weekly-catalog.ts
//
// The engine has code that merged with nobody reading it (#2923), and this
// process has the way into the VPS. So the engine, and the install of what it
// needs, run in containers that see only the folders and the variables each
// one is given (`box`): the update has the network and the TMDB key and no
// data of ours, the build has filmes-dados and neither.
//
// The update runs from this checkout, which knows how to keep a source's last
// copy (#4078), and the build from the live image's commit, so that its schema
// is the live one.
//
// The repository's logs are public. What is said is made here, of numbers,
// dates, names of dumps and codes: never what a command printed, since the
// engine's errors quote filmes-dados and git's quote its address.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { spawn, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statfsSync,
} from 'node:fs'
import { freemem, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import {
  addedFilms,
  checkBuilt,
  checksConfig,
  type Counts,
  COUNTS_SQL,
  KINDS,
  vectorFilms,
} from './catalog-checks.ts'
import { runCommand as catalogStore } from './catalog-store.ts'
import { checkDatabase } from './database-file.ts'
import {
  APP,
  checkVersion,
  databaseUploadPlan,
  type VpsPaths,
  vpsPaths,
} from './deploy-plan.ts'
import { keyFile } from './ssh-key.ts'
import { duration } from './stopwatch.ts'
import {
  dataRepoFrom,
  followThePlan,
  overSsh,
  type Target,
  targetFrom,
  type Vps,
} from './vps.ts'
import {
  dropUnusedScript,
  vpsReason,
  weeklyVersion,
  type WeeklyPlan,
} from './weekly-catalog-plan.ts'

const REPO = resolve(import.meta.dirname, '../..')

export type Env = Record<string, string | undefined>

/** The line of `GITHUB_OUTPUT` with why a job stopped, for the issue
 * (`.github/scripts/weekly-issue.ts`): the sentences of the public log. */
export const stoppedOutput = (reasons: readonly string[]) =>
  `stopped=${JSON.stringify(reasons)}\n`

/** What a command gave back. */
type Ran = { status: number | null; stdout: string; stderr: string }

/** Runs a command with exactly `env`. */
export type Tool = (
  command: string,
  args: readonly string[],
  options: { env: Env },
) => Ran

/** The most the machine used while the run went, in bytes. */
type Peaks = { memory: number; disk: number }

/** Why the run stopped, in words that may be public. */
export class Stopped extends Error {}

/** Does what only throws words made for the log: `vps.ts` and
 * `catalog-store.ts` never say the host, the key or what a file holds. */
export function plainly<T>(does: () => T): T {
  try {
    return does()
  } catch (error) {
    throw new Stopped(error instanceof Error ? error.message : 'no reason')
  }
}

// --- what is live ------------------------------------------------------------

/** Prints `<image's commit> <database> <schema> <films> <shows> <episodes>` of
 * what is live, only reading, with the Node of the live image as `liveDatabaseProbe`
 * does. */
export function liveProbe(paths: VpsPaths = vpsPaths()) {
  return String.raw`SHA=$(cat live 2>/dev/null || true)
DB=$(cat db-live 2>/dev/null || true)
[ -n "$SHA" ] && [ -n "$DB" ] && [ -f "${paths.data}/db/$DB.sqlite" ] || { echo "No app or no database is live on the VPS." >&2; exit 1; }
COUNTS=$(docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v ${paths.data}:/data "${APP.container}:sha-$SHA" \
  node -e 'const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
    const db = new DatabaseSync(process.argv[1], {readOnly:true})
    const { schema, films, shows, episodes } = db.prepare(${'`'}${COUNTS_SQL.replaceAll("'", `'"'"'`)}${'`'}).get()
    console.log(schema, films, shows, episodes)
    db.close()' "/data/db/$DB.sqlite")
echo "$SHA $DB $COUNTS"
`
}

type Live = { sha: string; database: string; counts: Counts }

export function parseLiveProbe(line: string): Live {
  const found = /^([0-9a-f]{40}) ([\w-]+) (\d+) (\d+) (\d+) (\d+)$/.exec(
    line.trim(),
  )
  if (!found) throw new Stopped('The VPS did not say what is live.')
  const [schema, films, shows, episodes] = found.slice(3).map(Number)
  checkVersion(found[2]!)
  return {
    sha: found[1]!,
    database: found[2]!,
    counts: {
      schema: schema!,
      films: films!,
      shows: shows!,
      episodes: episodes!,
    },
  }
}

// --- commands ----------------------------------------------------------------

/** What killed a command that gave no answer, from codes alone. */
function deathOf({ status, stdout, stderr }: Ran) {
  // `ERR_MODULE_NOT_FOUND` of Node, `ERR_PNPM_…`, or `code: 'ENOSPC'`.
  const code = /\bERR_[A-Z0-9_]+\b|(?<=\bcode: ')E[A-Z0-9]+(?=')/.exec(
    `${stderr}\n${stdout}`,
  )?.[0]
  const memory =
    status === 137 || /heap out of memory/.test(stderr)
      ? 'killed, perhaps for lack of memory'
      : undefined
  return [`exit ${status ?? 'by a signal'}`, memory, code]
    .filter(Boolean)
    .join(', ')
}

/** The engine's answer: the last line it printed, as JSON. */
function answerOf({ stdout }: Ran): Record<string, unknown> {
  try {
    const answer: unknown = JSON.parse(stdout.trim().split('\n').at(-1) ?? '')
    if (typeof answer === 'object' && answer !== null)
      return answer as Record<string, unknown>
  } catch {
    // Not an answer: whoever asked says how the process ended.
  }
  return {}
}

/** Runs a command and returns what it printed; a failure stops the run with
 * the engine's code or the exit code. */
export function must(ran: Ran) {
  if (ran.status === 0) return ran
  const { code } = (answerOf(ran)['error'] ?? {}) as { code?: unknown }
  throw new Stopped(
    typeof code === 'string' && /^[a-z_]+$/.test(code) ? code : deathOf(ran),
  )
}

/** The whole Node 24 image: the engine is run by `node`, and Corepack brings
 * the pnpm of `package.json`. */
const IMAGE = 'node:24'

type Box = {
  /** What the container sees: `[here, there]`, read-only unless `writes`. */
  folders: readonly (readonly [string, string, 'writes'?])[]
  /** Its variables, which are public. */
  variables?: Record<string, string>
  /** The names of the ones it takes from `env`, which are not. */
  secrets?: readonly string[]
  network: 'bridge' | 'none'
  command: readonly string[]
}

/** The command line of a container that has nothing but what `box` names. */
function boxArgs({ folders, variables = {}, secrets = [], ...box }: Box) {
  const { getuid, getgid } = process
  return [
    'run',
    '--rm',
    '--init',
    ...(getuid && getgid ? ['--user', `${getuid()}:${getgid()}`] : []),
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--network',
    box.network,
    ...folders.flatMap(([here, there, writes]) => [
      '-v',
      `${here}:${there}${writes ? '' : ':ro'}`,
    ]),
    ...Object.entries({
      HOME: '/tmp',
      TZ: 'America/Sao_Paulo',
      ...variables,
    }).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
    // The value goes in the environment, not on the command line.
    ...secrets.flatMap((name) => ['-e', name]),
    '-w',
    '/repo',
    IMAGE,
    ...box.command,
  ]
}

/** Only the engine's five dependencies, and the engine where the scripts of
 * `frontend/` look for it. */
const INSTALL = `corepack pnpm install --frozen-lockfile --prod --ignore-scripts --filter @filmes/engine
mkdir -p node_modules/@filmes
ln -sfn ../../packages/engine node_modules/@filmes/engine`

// --- the report --------------------------------------------------------------

type Kept = { source: string; date: string; reason: string }

/** The sources that stayed old, from the update's answer. `warnings` says the
 * same with words of the network, and stays here. */
function keptOf(answer: Record<string, unknown>): Kept[] {
  const { kept } = answer
  if (!Array.isArray(kept))
    throw new Stopped('the update did not say which sources it kept')
  return (kept as Record<string, unknown>[]).map((entry) => {
    const source = String(entry['source'])
    const date = String(entry['date'])
    const reason = String(entry['reason'])
    if (!/^[a-z0-9-]+$/.test(source) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new Stopped('the update named a source it cannot have kept')
    return {
      source,
      date,
      reason: /^[\p{L}\d :;,.()-]{1,200}$/u.test(reason)
        ? reason
        : 'another reason',
    }
  })
}

type Dumps = Record<string, { sha256: string; date: string }>

const dumpsOf = (versions: string) =>
  (JSON.parse(readFileSync(versions, 'utf8')) as { dumps: Dumps }).dumps

type Report = {
  live?: Live
  counts?: Counts | null
  before?: Dumps
  after?: Dumps
  kept?: readonly Kept[]
  phases: { name: string; ms: number }[]
}

export const table = (head: readonly string[], rows: readonly string[][]) =>
  [head, head.map(() => '---'), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n')

const gigabytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`

const signed = (n: number) => (n < 0 ? String(n) : `+${n}`)

/** The run's summary, in Markdown. */
function reportOf(
  { live, counts, before, after, kept, phases }: Report,
  problems: readonly string[],
  peaks: Peaks,
  publishes: boolean,
) {
  const parts = [
    `## Weekly update of the Catálogo, ${publishes ? 'the build' : 'dry run'}`,
    problems.length === 0
      ? `The database passed every check. ${publishes ? 'It is on the VPS, and the next job publishes it.' : 'Nothing was published.'}`
      : `The run stopped, and nothing was published:\n\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
  ]
  if (live)
    parts.push(
      `Built at the live image's commit, ${live.sha}.`,
      table(
        ['Titles', 'Live', 'Built', 'Change'],
        KINDS.map((kind) => {
          const now = counts?.[kind]
          const was = live.counts[kind]
          return now === undefined
            ? [kind, String(was), 'not counted', '']
            : [kind, String(was), String(now), signed(now - was)]
        }),
      ),
    )
  if (kept?.length)
    parts.push(
      '### Sources that did not come and kept their last copy',
      table(
        ['Source', 'Copy of', 'Reason'],
        kept.map(({ source, date, reason }) => [source, date, reason]),
      ),
    )
  if (before && after)
    parts.push(
      '### Date of each source',
      table(
        ['Dump', 'Pinned before', 'Now'],
        Object.entries(after).map(([name, { date }]) => [
          name,
          before[name]?.date ?? 'not pinned',
          date,
        ]),
      ),
    )
  parts.push(
    '### Cost',
    table(
      ['What', 'How much'],
      [
        ...phases.map(({ name, ms }) => [name, duration(ms)]),
        ['Total', duration(phases.reduce((sum, { ms }) => sum + ms, 0))],
        ['Peak memory of the machine', gigabytes(peaks.memory)],
        ['Peak disk of the run', gigabytes(peaks.disk)],
      ],
    ),
  )
  return `${parts.join('\n\n')}\n`
}

// --- the run -----------------------------------------------------------------

type Weekly = {
  env: Env
  /** This checkout. */
  repo: string
  /** An empty folder for everything the run makes. */
  work: string
  connect: (target: Target) => Vps
  run: Tool
  say: (line: string) => void
  /** Where the summary goes. */
  summarize: (text: string) => void
  /** Leaves the plan for the job that publishes. */
  handOver: (plan: WeeklyPlan) => void
  /** Leaves why it stopped for the job that opens the issue. */
  stopped: (problems: readonly string[]) => void
  peaks: () => Peaks
  paths?: VpsPaths
}

const publishes = (env: Env) => env.PUBLISH === 'true'

/** The secrets of the run; the first one missing stops it. */
function accessOf(env: Env) {
  const target = targetFrom(env)
  if (typeof target === 'string') throw new Stopped(target)
  const data = dataRepoFrom(env)
  if (typeof data === 'string') throw new Stopped(data)
  if (data === undefined) throw new Stopped('FILMES_DATA_REMOTE is missing.')
  // Without it the update keeps the TMDB of last week and says nothing new.
  if (!env.FILMES_TMDB_CHAVE) throw new Stopped('FILMES_TMDB_CHAVE is missing.')
  // The manifest lands on `master`, so it starts from the one there.
  if (publishes(env) && env.GITHUB_REF !== 'refs/heads/master')
    throw new Stopped('Only a run from master publishes: ask for a dry run.')
  return { target, data }
}

type Git = (...args: string[]) => string

/** Fetches `master` to `FETCH_HEAD`; the schema its code expects. */
export function masterSchema(git: Git) {
  git('fetch', '--quiet', '--depth', '1', 'origin', 'master')
  const source = git(
    'show',
    'FETCH_HEAD:packages/engine/src/rebuild/schema-version.ts',
  )
  return Number(/SCHEMA_VERSION = (\d+)/.exec(source)?.[1])
}

export const pendingRelease = (master: number, live: number) =>
  `A database release is pending: master expects schema ${master}, and the live database has ${live}. Publish it by hand (pnpm db:publish --build), then run this again.`

/** Puts what a run made on the VPS, with nothing live yet: the private files
 * first, as the ones of the new database (#4077), and then the database. */
function stage({
  vps,
  say,
  phase,
  version,
  file,
  sendFiles,
  paths,
}: {
  vps: Vps
  say: (line: string) => void
  phase: <T>(name: string, does: () => T) => T
  version: string
  file: string
  sendFiles: () => void
  paths: VpsPaths
}) {
  const drop = () => {
    const said = vps.run(dropUnusedScript(paths)).trim()
    if (said) say(said)
  }
  phase('Make room on the VPS', () => plainly(drop))
  phase('Send the private files', () => plainly(sendFiles))
  phase('Send the database', () => {
    const size = plainly(() => checkDatabase(file))
    try {
      const steps = databaseUploadPlan({ file, size, version, paths })
      plainly(() => followThePlan({ steps, vps, say }))
    } catch (error) {
      try {
        drop()
      } catch {
        // The upload's own reason says more, and the next run drops it.
      }
      throw error
    }
  })
}

/** Does the run's work, writing in `report` as it learns; the problems of the
 * built database. */
function work(
  {
    env,
    repo,
    work: folder,
    connect,
    run,
    say,
    handOver,
    paths: onVps = vpsPaths(),
  }: Weekly,
  report: Report,
) {
  const at = (...names: string[]) => join(folder, ...names)
  // What a program needs of the machine, and nothing of ours.
  const plain: Env = { PATH: env.PATH, HOME: env.HOME }
  const phase = <T>(name: string, does: () => T): T => {
    say(`${name}…`)
    const start = performance.now()
    try {
      return does()
    } catch (error) {
      if (error instanceof Stopped)
        throw new Stopped(`${name}: ${error.message}`)
      throw error
    } finally {
      const ms = performance.now() - start
      report.phases.push({ name, ms })
      say(`${name} took ${duration(ms)}.`)
    }
  }
  const git = (...args: string[]) =>
    must(run('git', ['-C', repo, ...args], { env: plain })).stdout.trim()
  const box = (asked: Box) => {
    const secrets = Object.fromEntries(
      (asked.secrets ?? []).map((name) => [name, env[name]]),
    )
    return must(
      run('docker', boxArgs(asked), { env: { ...plain, ...secrets } }),
    )
  }

  const { target, data } = accessOf(env)
  for (const name of ['catalog', 'state', 'out'])
    mkdirSync(at(name), { recursive: true })

  const vps = connect(target)
  const live = phase('Ask what is live', () =>
    parseLiveProbe(plainly(() => vps.run(liveProbe()))),
  )
  report.live = live
  const pending = phase("Look at master's schema", () => {
    const master = masterSchema(git)
    return master === live.counts.schema ? null : master
  })
  if (pending !== null)
    throw new Stopped(pendingRelease(pending, live.counts.schema))

  const versions = at('state', 'catalog-versions.json')
  copyFileSync(join(repo, 'config/catalog-versions.json'), versions)
  report.before = dumpsOf(versions)
  const store = (...argv: string[]) =>
    catalogStore({
      argv,
      env,
      connect: () => vps,
      say,
      local: {
        catalog: at('catalog'),
        versions,
        cache: at('state', 'cache.sqlite'),
      },
      paths: onVps,
    })
  phase('Fetch the private store', () => plainly(() => store('fetch')))

  const head = git('rev-parse', 'HEAD')
  const trees = phase('Check out the code', () => {
    const treeOf = (sha: string) => {
      const tree = at(`code-${sha}`)
      if (sha !== head) git('fetch', '--quiet', '--depth', '1', 'origin', sha)
      git('worktree', 'add', '--quiet', '--detach', tree, sha)
      return tree
    }
    const update = treeOf(head)
    return { update, build: live.sha === head ? update : treeOf(live.sha) }
  })
  phase('Install the engine', () => {
    for (const tree of new Set([trees.update, trees.build]))
      box({
        folders: [[tree, '/repo', 'writes']],
        variables: { COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', CI: 'true' },
        network: 'bridge',
        command: ['bash', '-euc', INSTALL],
      })
  })

  const state = [at('state'), '/state', 'writes'] as const
  const paths = {
    FILMES_CATALOGO: '/catalog',
    FILMES_VERSOES: '/state/catalog-versions.json',
    FILMES_CACHE: '/state/cache.sqlite',
  }
  report.kept = phase('Update the dumps', () =>
    keptOf(
      answerOf(
        box({
          folders: [
            [trees.update, '/repo'],
            [at('catalog'), '/catalog', 'writes'],
            state,
          ],
          variables: paths,
          secrets: ['FILMES_TMDB_CHAVE'],
          network: 'bridge',
          command: ['node', 'frontend/scripts/catalog-update.ts'],
        }),
      ),
    ),
  )
  if (report.kept.length === 0) say('Every source came.')
  for (const { source, date, reason } of report.kept)
    say(`${source} kept its copy of ${date}: ${reason}.`)
  const dumps = dumpsOf(versions)
  report.after = dumps

  phase('Fetch filmes-dados', () =>
    must(
      run(
        'git',
        [
          'clone',
          '--quiet',
          '--depth',
          '1',
          '-c',
          'core.autocrlf=false',
          data.remote,
          at('data'),
        ],
        {
          env: {
            ...plain,
            GIT_SSH_COMMAND: `ssh -F /dev/null -i ${keyFile(data.key)} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null`,
          },
        },
      ),
    ),
  )
  phase('Build the database', () =>
    box({
      folders: [
        [trees.build, '/repo'],
        [at('catalog'), '/catalog'],
        state,
        [at('data'), '/data'],
        [at('out'), '/out', 'writes'],
      ],
      variables: {
        ...paths,
        FILMES_CONFIG: '/repo/config',
        FILMES_DADOS: '/data',
        FILMES_BANCO: '/out/filmes.sqlite',
      },
      network: 'none',
      command: ['node', 'frontend/scripts/db-rebuild.ts'],
    }),
  )

  const file = at('out', 'filmes.sqlite')
  const { problems, counts, lines } = phase('Check the database', () => {
    const vectors = dumps['embeddings.jsonl.gz']
    return checkBuilt({
      file,
      live: live.counts,
      ...plainly(() => checksConfig(join(repo, 'config'))),
      vectors: vectors
        ? vectorFilms(at('catalog', vectors.sha256, 'embeddings.jsonl.gz'))
        : [],
      added: addedFilms(at('data')),
    })
  })
  report.counts = counts
  for (const line of lines) say(`Check, ${line}.`)
  if (problems.length > 0 || !publishes(env)) return problems

  const version = plainly(() => weeklyVersion(env.GITHUB_RUN_ID))
  stage({
    vps,
    say,
    phase,
    version,
    file,
    sendFiles: () => store('send', '--database', version),
    paths: onVps,
  })
  handOver({
    replaces: live.database,
    schema: live.counts.schema,
    manifest: readFileSync(versions, 'utf8'),
  })
  return problems
}

/** An error nobody foresaw, by its kind: its words may be private. */
export function kindOf(error: unknown) {
  if (!(error instanceof Error)) return 'an unknown error'
  const { code } = error as NodeJS.ErrnoException
  return typeof code === 'string' && /^\w+$/.test(code)
    ? `${error.name} ${code}`
    : error.name
}

/** Runs it all and writes the summary, whatever happens; whether the database
 * passed and, to be published, went up. */
export function runWeekly(weekly: Weekly): boolean {
  const report: Report = { phases: [] }
  let problems: string[]
  try {
    problems = work(weekly, report)
  } catch (error) {
    const where = report.phases.at(-1)?.name ?? 'Start'
    problems = [
      error instanceof Stopped ? error.message : `${where}: ${kindOf(error)}`,
    ]
  }
  for (const problem of problems) weekly.say(`Stopped. ${problem}`)
  if (problems.length > 0) weekly.stopped(problems)
  weekly.summarize(
    reportOf(report, problems, weekly.peaks(), publishes(weekly.env)),
  )
  return problems.length === 0
}

// --- the machine -------------------------------------------------------------

/** Room for the output of the longest command: the engine prints a line for
 * each step. */
const MAX_OUTPUT = 256 * 1024 ** 2

export const spawnTool: Tool = (command, args, { env }) => {
  const { status, stdout, stderr } = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT,
  })
  return { status, stdout: stdout ?? '', stderr: stderr ?? '' }
}

/** The VPS from a runner. A first connection that times out is common there
 * (#1835), and by then the build took half an hour: it waits longer than a
 * deploy. What a script wrote as it failed never reaches the public log, only
 * the reason `vpsReason` knows in it. */
export function fromRunner(target: Target): Vps {
  let said = ''
  const vps = overSsh(
    { ...target, key: keyFile(target.key) },
    {
      waitsMs: [5_000, 15_000, 30_000, 60_000],
      say: (line) => console.log(`[vps] ${line}`),
      writeErr: (text) => {
        said += text
      },
    },
  )
  return {
    ...vps,
    run(script) {
      said = ''
      try {
        return vps.run(script)
      } catch (error) {
        const own = error instanceof Error ? error.message : ''
        throw new Error(vpsReason(`${said}\n${own}`))
      }
    },
  }
}

const used = (folder: string) => {
  const { blocks, bfree, bsize } = statfsSync(folder)
  return { memory: totalmem() - freemem(), disk: (blocks - bfree) * bsize }
}

/** Writes what the machine uses, each 2 seconds, until it is stopped. A
 * process of its own, since the run waits for its commands without looking. */
function watch(folder: string, log: string) {
  setInterval(() => {
    const { memory, disk } = used(folder)
    appendFileSync(log, `${memory} ${disk}\n`)
  }, 2000)
}

/** The peaks of a `watch`'s log; the disk is what the run added to `start`. */
export function peaksOf(log: string, start: number): Peaks {
  const peaks = { memory: 0, disk: 0 }
  for (const line of log.trim().split('\n')) {
    const [memory = 0, disk = 0] = line.split(' ').map(Number)
    peaks.memory = Math.max(peaks.memory, memory)
    peaks.disk = Math.max(peaks.disk, disk - start)
  }
  return peaks
}

function main() {
  const { RUNNER_TEMP, GITHUB_STEP_SUMMARY, GITHUB_OUTPUT } = process.env
  if (!RUNNER_TEMP || !GITHUB_STEP_SUMMARY || !GITHUB_OUTPUT)
    throw new Error('It runs on GitHub Actions (weekly-catalog.yml).')
  const folder = join(RUNNER_TEMP, 'weekly-catalog')
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder)
  const log = join(folder, 'usage.log')
  const start = used(folder)
  appendFileSync(log, `${start.memory} ${start.disk}\n`)
  const watcher = spawn(
    process.execPath,
    [import.meta.filename, 'watch', folder, log],
    { env: {}, stdio: 'ignore' },
  )
  try {
    const passed = runWeekly({
      env: process.env,
      repo: REPO,
      work: folder,
      connect: fromRunner,
      run: spawnTool,
      say: (line) => console.log(`[weekly] ${line}`),
      summarize: (text) => appendFileSync(GITHUB_STEP_SUMMARY, text),
      handOver: (plan) =>
        appendFileSync(GITHUB_OUTPUT, `plan=${JSON.stringify(plan)}\n`),
      stopped: (problems) =>
        appendFileSync(GITHUB_OUTPUT, stoppedOutput(problems)),
      peaks: () => peaksOf(readFileSync(log, 'utf8'), start.disk),
    })
    if (!passed) process.exitCode = 1
  } finally {
    watcher.kill()
  }
}

if (import.meta.main) {
  const [mode, folder, log] = process.argv.slice(2)
  if (mode === 'watch' && folder && log) watch(folder, log)
  else main()
}
