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

import { spawn } from 'node:child_process'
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
  checkBuilt,
  checksConfig,
  type Counts,
  COUNTS_SQL,
  KINDS,
  vectorFilms,
} from './catalog-checks.ts'
import { type Dumps, dumpsOf } from './catalog-manifest.ts'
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
  type Target,
  targetFrom,
  type Vps,
} from './vps.ts'
import {
  dropUnusedScript,
  weeklyVersion,
  type WeeklyPlan,
} from './weekly-catalog-plan.ts'
import { keptReason, updateFailure } from './weekly-reasons.ts'
import {
  answerOf,
  type Env,
  fromRunner,
  masterSchema,
  must,
  pendingRelease,
  type Phases,
  plainly,
  problemOf,
  spawnTool,
  Stopped,
  stoppedOutput,
  table,
  timed,
  type Tool,
} from './weekly-run.ts'

const REPO = resolve(import.meta.dirname, '../..')

/** The most the machine used while the run went, in bytes. */
type Peaks = { memory: number; disk: number }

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

/** Only the engine's five dependencies, and what the scripts of `frontend/`
 * import where they look for it: the engine, and the `effect` it has. */
const INSTALL = `corepack pnpm install --frozen-lockfile --prod --ignore-scripts --filter @filmes/engine
mkdir -p node_modules/@filmes
ln -sfn ../../packages/engine node_modules/@filmes/engine
ln -sfn ../packages/engine/node_modules/effect node_modules/effect`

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
    if (!/^[a-z0-9-]+$/.test(source) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new Stopped('the update named a source it cannot have kept')
    return { source, date, reason: keptReason(String(entry['reason'])) }
  })
}

type Report = {
  live?: Live
  counts?: Counts | null
  before?: Dumps
  after?: Dumps
  kept?: readonly Kept[]
  phases: Phases
}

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
  folder: string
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

/** The ids the engine read of the catalog additions. */
function addedOf({ added }: Record<string, unknown>): string[] {
  if (
    !Array.isArray(added) ||
    !added.every((id) => typeof id === 'string' && /^tt\d+$/.test(id))
  )
    throw new Stopped('the engine did not say which films they are')
  return added as string[]
}

/** A run under way: what its steps share. */
type Job = Weekly & {
  report: Report
  phase: ReturnType<typeof timed>
  vps: Vps
  onVps: VpsPaths
  /** The manifest the update writes, a copy of this checkout's. */
  versions: string
}

const inFolder = ({ folder }: Weekly, ...names: string[]) =>
  join(folder, ...names)

/** What a program needs of the machine, and nothing of ours. */
const plainEnv = ({ PATH, HOME }: Env): Env => ({ PATH, HOME })

const git = ({ env, repo, run }: Weekly, ...args: string[]) =>
  must(run('git', ['-C', repo, ...args], { env: plainEnv(env) })).stdout.trim()

/** Runs a container, with the secrets it names. */
function runBox({ env, run }: Weekly, asked: Box) {
  const secrets = Object.fromEntries(
    (asked.secrets ?? []).map((name) => [name, env[name]]),
  )
  return run('docker', boxArgs(asked), {
    env: { ...plainEnv(env), ...secrets },
  })
}

/** Runs `pnpm catalog:store` on this run's folder. */
const storeOf = (job: Job, ...argv: string[]) =>
  catalogStore({
    argv,
    env: job.env,
    connect: () => job.vps,
    say: job.say,
    local: {
      catalog: inFolder(job, 'catalog'),
      versions: job.versions,
      cache: inFolder(job, 'state', 'cache.sqlite'),
    },
    paths: job.onVps,
  })

/** What is live; it stops when `master` waits for a release. */
function lookAtLive(job: Job) {
  const { phase, vps, onVps } = job
  const live = phase('Ask what is live', () =>
    parseLiveProbe(plainly(() => vps.run(liveProbe(onVps)))),
  )
  job.report.live = live
  const pending = phase("Look at master's schema", () => {
    const master = masterSchema((...args) => git(job, ...args))
    return master === live.counts.schema ? null : master
  })
  if (pending !== null)
    throw new Stopped(pendingRelease(pending, live.counts.schema))
  return live
}

/** The checkout that updates, which is this one's commit, and the one that
 * builds, which is the live image's. */
type Trees = { update: string; build: string }

/** Checks the two out, each with the engine installed. */
function prepareTrees(job: Job, live: Live): Trees {
  const head = git(job, 'rev-parse', 'HEAD')
  const trees = job.phase('Check out the code', () => {
    const treeOf = (sha: string) => {
      const tree = inFolder(job, `code-${sha}`)
      if (sha !== head)
        git(job, 'fetch', '--quiet', '--depth', '1', 'origin', sha)
      git(job, 'worktree', 'add', '--quiet', '--detach', tree, sha)
      return tree
    }
    const update = treeOf(head)
    return { update, build: live.sha === head ? update : treeOf(live.sha) }
  })
  job.phase('Install the engine', () => {
    for (const tree of new Set([trees.update, trees.build]))
      must(
        runBox(job, {
          folders: [[tree, '/repo', 'writes']],
          variables: { COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', CI: 'true' },
          network: 'bridge',
          command: ['bash', '-euc', INSTALL],
        }),
      )
  })
  return trees
}

/** Where the engine finds the catalog and the state, in a container. */
const CATALOG_PATHS = {
  FILMES_CATALOGO: '/catalog',
  FILMES_VERSOES: '/state/catalog-versions.json',
  FILMES_CACHE: '/state/cache.sqlite',
}

/** Updates the dumps, and reports what came; what the manifest pins now. */
function updateDumps(job: Job, trees: Trees, pinned: Dumps) {
  const { report, say } = job
  report.kept = job.phase('Update the dumps', () => {
    const updated = runBox(job, {
      folders: [
        [trees.update, '/repo'],
        [inFolder(job, 'catalog'), '/catalog', 'writes'],
        [inFolder(job, 'state'), '/state', 'writes'],
      ],
      variables: CATALOG_PATHS,
      secrets: ['FILMES_TMDB_CHAVE'],
      network: 'bridge',
      command: ['node', 'frontend/scripts/catalog-update.ts'],
    })
    const why = updateFailure(answerOf(updated), Object.keys(pinned))
    if (why) throw new Stopped(why)
    return keptOf(answerOf(must(updated)))
  })
  if (report.kept.length === 0) say('Every source came.')
  for (const { source, date, reason } of report.kept)
    say(`${source} kept its copy of ${date}: ${reason}.`)
  const dumps = dumpsOf(readFileSync(job.versions, 'utf8'))
  report.after = dumps
  return dumps
}

/** Fetches filmes-dados and reads the ids of its catalog additions. */
function fetchData(
  job: Job,
  trees: Trees,
  { remote, key }: ReturnType<typeof accessOf>['data'],
) {
  const data = inFolder(job, 'data')
  job.phase('Fetch filmes-dados', () =>
    must(
      job.run(
        'git',
        [
          'clone',
          '--quiet',
          '--depth',
          '1',
          '-c',
          'core.autocrlf=false',
          remote,
          data,
        ],
        {
          env: {
            ...plainEnv(job.env),
            GIT_SSH_COMMAND: `ssh -F /dev/null -i ${keyFile(key)} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null`,
          },
        },
      ),
    ),
  )
  return job.phase('Read the catalog additions', () =>
    addedOf(
      answerOf(
        must(
          runBox(job, {
            folders: [
              [trees.update, '/repo'],
              [data, '/data'],
            ],
            variables: { FILMES_CONFIG: '/repo/config', FILMES_DADOS: '/data' },
            network: 'none',
            command: ['node', 'frontend/scripts/catalog-additions.ts'],
          }),
        ),
      ),
    ),
  )
}

/** Builds the database at the live image's commit; its file. */
function buildDatabase(job: Job, trees: Trees) {
  job.phase('Build the database', () =>
    must(
      runBox(job, {
        folders: [
          [trees.build, '/repo'],
          [inFolder(job, 'catalog'), '/catalog'],
          [inFolder(job, 'state'), '/state', 'writes'],
          [inFolder(job, 'data'), '/data'],
          [inFolder(job, 'out'), '/out', 'writes'],
        ],
        variables: {
          ...CATALOG_PATHS,
          FILMES_CONFIG: '/repo/config',
          FILMES_DADOS: '/data',
          FILMES_BANCO: '/out/filmes.sqlite',
        },
        network: 'none',
        command: ['node', 'frontend/scripts/db-rebuild.ts'],
      }),
    ),
  )
  return inFolder(job, 'out', 'filmes.sqlite')
}

/** Checks the built database against the live one; its problems. */
function checkAgainstLive(
  job: Job,
  {
    file,
    live,
    dumps,
    added,
  }: { file: string; live: Live; dumps: Dumps; added: string[] },
) {
  const { problems, counts, lines } = job.phase('Check the database', () => {
    const vectors = dumps['embeddings.jsonl.gz']
    return checkBuilt({
      file,
      live: live.counts,
      ...plainly(() => checksConfig(join(job.repo, 'config'))),
      vectors: vectors
        ? vectorFilms(
            inFolder(job, 'catalog', vectors.sha256, 'embeddings.jsonl.gz'),
          )
        : [],
      added,
    })
  })
  job.report.counts = counts
  for (const line of lines) job.say(`Check, ${line}.`)
  return problems
}

/** Puts the database on the VPS and leaves the plan for the next job. */
function handOverDatabase(job: Job, file: string, live: Live) {
  const { vps, say, phase, onVps } = job
  const version = plainly(() => weeklyVersion(job.env.GITHUB_RUN_ID))
  stage({
    vps,
    say,
    phase,
    version,
    file,
    sendFiles: () => storeOf(job, 'send', '--database', version),
    paths: onVps,
  })
  job.handOver({
    replaces: live.database,
    schema: live.counts.schema,
    manifest: readFileSync(job.versions, 'utf8'),
  })
}

/** Does the run's work, writing in `report` as it learns; the problems of the
 * built database. */
function buildAndCheck(weekly: Weekly, report: Report) {
  const { env, repo, connect, say, paths: onVps = vpsPaths() } = weekly
  const phase = timed(say, report.phases)
  const { target, data } = accessOf(env)
  for (const name of ['catalog', 'state', 'out'])
    mkdirSync(inFolder(weekly, name), { recursive: true })
  const versions = inFolder(weekly, 'state', 'catalog-versions.json')
  const vps = connect(target)
  const job: Job = { ...weekly, report, phase, vps, onVps, versions }

  const live = lookAtLive(job)
  copyFileSync(join(repo, 'config/catalog-versions.json'), versions)
  const pinned = dumpsOf(readFileSync(versions, 'utf8'))
  report.before = pinned
  phase('Fetch the private store', () => plainly(() => storeOf(job, 'fetch')))

  const trees = prepareTrees(job, live)
  const dumps = updateDumps(job, trees, pinned)
  const added = fetchData(job, trees, data)
  const file = buildDatabase(job, trees)
  const problems = checkAgainstLive(job, { file, live, dumps, added })
  if (problems.length === 0 && publishes(env)) handOverDatabase(job, file, live)
  return problems
}

/** Runs it all and writes the summary, whatever happens; whether the database
 * passed and, to be published, went up. */
export function runWeekly(weekly: Weekly): boolean {
  const report: Report = { phases: [] }
  let problems: string[]
  try {
    problems = buildAndCheck(weekly, report)
  } catch (error) {
    problems = [problemOf(error, report.phases)]
  }
  for (const problem of problems) weekly.say(`Stopped. ${problem}`)
  if (problems.length > 0) weekly.stopped(problems)
  weekly.summarize(
    reportOf(report, problems, weekly.peaks(), publishes(weekly.env)),
  )
  return problems.length === 0
}

// --- the machine -------------------------------------------------------------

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
      folder,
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
