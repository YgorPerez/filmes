// The hourly routine (#2933): looks for new Falhas on the site and, only when there is one, has an agent repeat and
// fix it, proves the fix, merges it with every check green, waits for the site to have it and says so.
//
//   pnpm failures:routine run       # one run, what the timer does
//   pnpm failures:routine pause     # nothing new starts, nothing is merged or published; `resume` undoes it
//   pnpm failures:routine status    # paused or not, the last run, and what waits
//   pnpm failures:routine install   # its two checkouts and the systemd units, left off
//   pnpm failures:routine update    # what `master` has that it does not run yet; with that commit's sha, moves to it
//   pnpm failures:routine clean     # deletes the temporary links and folders a run left
//
// How it is held, and what each file does: docs/agents/failure-routine.md. It needs `~/.config/filmes/routine.env`
// (600) with `CLAUDE_CODE_OAUTH_TOKEN`, the login of `mcp-token.ts` as an admin, and `gh` signed in as the owner.
// Exit codes: 0 done, nothing new, paused or already running; 1 something failed; 2 wrong usage.

import { execFile } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join, posix } from 'node:path'
import { parseEnv } from 'node:util'
import type { KeptReport } from '@filmes/engine'
import { failureReportOf } from '@filmes/engine/failure-fields'
import { checkLive } from '../check-live.ts'
import { releaseHere } from '../finder-release.ts'
import { runAgent } from './agent.ts'
import { behind, coming, moveTo } from './own-code.ts'
import { makeGitHub } from './github.ts'
import { prove } from './proof.ts'
import { discard } from './sandbox.ts'
import { State, type Job, type LastRun } from './state.ts'
import {
  advance,
  mayStart,
  newJob,
  notRepeated,
  today,
  UsageLimit,
  type World,
} from './steps.ts'
import { inTurn, run, Workspace } from './workspace.ts'

const SITE = 'finder.temestudo.cloud'
const REPOSITORY = 'https://github.com/YgorPerez/filmes.git'
const UNIT = 'filmes-failures'
const CONFIG = join(homedir(), '.config', 'filmes', 'routine.env')

type News = {
  new: { failure: number; vouched: boolean }[]
  investigating: number[]
}

/** What waits on the site; null when nothing does. */
async function news({ failures }: World): Promise<News['new'] | null> {
  const { exit, out } = await failures('new')
  if (exit === 10) return null
  if (exit !== 0) throw new Error(`the check of new failures: exit ${exit}`)
  return (JSON.parse(out) as News).new.map(({ failure, vouched }) => ({
    failure: numberOf(failure),
    vouched: vouched === true,
  }))
}

/** An id of the site's: it goes in a command, a branch and a file's name. */
function numberOf(id: unknown) {
  if (!Number.isSafeInteger(id) || Number(id) < 1)
    throw new Error('the site gave an id that is no number')
  return Number(id)
}

/** Codes the hourly routine records as not_repeated for the Owner to read. */
function skipLacking(code: string) {
  if (code.startsWith('missed_')) return ['file'] as const
  // Slow playback starts and UI frame drops stay for the Owner to read (#4420).
  if (code === 'slow_start') return ['network'] as const
  if (code === 'low_fps') return ['device'] as const
  return undefined
}

/** The Falha as a job of its own, or where it was left with no report. */
async function take(world: World, failure: number): Promise<Job | string> {
  const { exit, out } = await world.failures('failure', String(failure))
  if (exit !== 0) throw new Error(`failures failure: exit ${exit}`)
  const { data } = (
    JSON.parse(out) as {
      untrusted: {
        data: { reports: KeptReport[] }
      }
    }
  ).untrusted
  // The code goes in the PR's title: only one of our own list does.
  const falha = failureReportOf(data)
  if (falha === undefined) throw new Error('the failure is not in the form')
  const { client, code } = falha
  const { reports } = data
  // With no error, all there is to go by is what a person wrote, which no
  // agent reads. The push that said so already went.
  if (code === 'reported') {
    const change = ['state', String(failure), 'not_repeated']
    const said = await world.failures(...change, '--lacking', 'steps')
    if (said.exit !== 0) throw new Error(`failures state: exit ${said.exit}`)
    return 'over'
  }
  const skipped = skipLacking(code)
  if (skipped !== undefined) return notRepeated(world, failure, skipped)
  // A stranger may add to a Falha of someone's: hers is the one read.
  const known = reports.find(
    (kept) => kept.account !== null || client === 'server',
  )
  const report = known ?? reports[0]
  if (report === undefined) return notRepeated(world, failure, ['steps'])
  const vouched = known !== undefined
  return newJob(
    { failure, report: numberOf(report.id), client, code, vouched },
    world.now(),
  )
}

async function clean(world: World) {
  for (const name of ['work', 'proof']) discard(world.state.at(name))
  const { exit } = await world.failures('clean', '--all')
  if (exit !== 0) throw new Error('a temporary link was not deleted')
}

/** One run; how it went. Each Falha fails alone. */
async function work(world: World): Promise<LastRun> {
  const { state } = world
  const now = () => new Date(world.now()).toISOString()
  const report: LastRun = {
    started: now(),
    ended: now(),
    result: 'nothing_new',
    failures: {},
    problem: null,
  }
  const failed = (failure: number | null, error: unknown) => {
    report.result = 'failed'
    report.problem = `see ${state.keepError(failure, error)}`
  }
  /** The account is over its limit: the agent waits for the next run. */
  let limited = false
  const go = async (failure: number, job: () => Promise<Job | string>) => {
    if (report.result !== 'failed') report.result = 'worked'
    try {
      const found = await job()
      report.failures[failure] =
        typeof found === 'string' ? found : await advance(world, found)
    } catch (error) {
      limited ||= error instanceof UsageLimit
      report.failures[failure] = 'failed'
      failed(failure, error)
    }
  }
  try {
    // What a run that died left, before anything new.
    await clean(world)
    await inTurn(state.jobs(), async (job) => {
      if (limited && job.phase === 'investigating') return
      await go(job.failure, async () => job)
    })
    for (;;) {
      if (state.paused || limited) break
      // What someone answers for goes first; the strangers' have a limit.
      const next = (await news(world))
        ?.filter(
          (found) =>
            report.failures[found.failure] === undefined &&
            mayStart(world, found),
        )
        .sort((a, b) => Number(b.vouched) - Number(a.vouched))[0]
      if (next === undefined) break
      await go(next.failure, () => take(world, next.failure))
    }
  } catch (error) {
    failed(null, error)
  } finally {
    await clean(world).catch((error: unknown) => failed(null, error))
  }
  report.ended = now()
  return report
}

/** The run of the timer. Costs one request when nothing is new. */
export async function runRoutine(world: World, say: (line: string) => void) {
  const { state } = world
  if (state.paused) {
    say('paused')
    return 0
  }
  const release = state.lock()
  if (release === null) {
    say('another run is on')
    return 0
  }
  try {
    state.openCount(today(world))
    const report = await work(world)
    state.ended(report)
    say(JSON.stringify(report))
    return report.result === 'failed' ? 1 : 0
  } finally {
    release()
  }
}

/** The login of Claude Code, from a file no one else reads. */
function login() {
  if (!existsSync(CONFIG)) throw new Error(`${CONFIG} is missing`)
  if ((statSync(CONFIG).mode & 0o077) !== 0)
    throw new Error(`${CONFIG} must be readable only by you (chmod 600)`)
  const { CLAUDE_CODE_OAUTH_TOKEN: token } = parseEnv(
    readFileSync(CONFIG, 'utf8'),
  )
  if (!token) throw new Error(`${CONFIG} has no CLAUDE_CODE_OAUTH_TOKEN`)
  return token
}

const FOLDER =
  process.env.FILMES_ROUTINE_DIR ??
  join(
    process.env.XDG_STATE_HOME ?? join(homedir(), '.local', 'state'),
    'filmes',
    'routine',
  )

function realWorld(state: State): World {
  const github = makeGitHub()
  const workspace = new Workspace(state.at('repo'), github.token)
  const command = join(import.meta.dirname, '..', 'failures.ts')
  return {
    state,
    workspace,
    github,
    prove,
    agent: (asked) => runAgent({ ...asked, login: login() }),
    failures: (...argv) =>
      new Promise((ended) => {
        execFile(
          process.execPath,
          [command, ...argv],
          {
            env: {
              ...process.env,
              FILMES_FAILURES_DIR: state.at('cases'),
              // The commit the case is repeated at.
              FILMES_FAILURES_CHECKOUT: workspace.checkout,
            },
            maxBuffer: 64 * 1024 * 1024,
          },
          (error, stdout) =>
            ended({
              exit: error === null ? 0 : Number(error.code ?? 1),
              out: stdout.trim(),
            }),
        )
      }),
    live: () =>
      fetch(`https://${SITE}/saude`, { cache: 'no-store' }).then(
        (answer) => (answer.ok ? answer.headers.get('x-finder-version') : null),
        () => null,
      ),
    siteWorks: async () =>
      (await checkLive({ host: SITE, mark: String(Date.now()) })).ok,
    release: releaseHere(workspace),
    user: [userInfo().username, homedir()],
    now: Date.now,
    wait: (ms) => new Promise((ready) => setTimeout(ready, ms)),
  }
}

/** Where the code of the timer's run is: never in `repo`, which each run
 * moves to what it merged. */
const ownFolder = (folder: string) => join(folder, 'own')

/** The unit files. The timer is written, and never enabled here. */
export function units(folder: string) {
  const script = posix.join(
    folder,
    'own',
    'frontend',
    'scripts',
    'routine',
    'main.ts',
  )
  // systemd reads `%` as its own.
  const command = `"${process.execPath}" "${script}"`.replaceAll('%', '%%')
  const service = [
    '[Unit]',
    'Description=Finder: repeats and fixes the new failures (#2933)',
    '',
    '[Service]',
    'Type=oneshot',
    `Environment="PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin"`,
    `Environment="FILMES_ROUTINE_DIR=${folder.replaceAll('%', '%%')}"`,
    `ExecStart=${command} run`,
    // Also after a run that was killed.
    `ExecStopPost=${command} clean`,
    'TimeoutStartSec=6h',
    'Nice=10',
    'IOSchedulingClass=idle',
  ]
  const timer = [
    '[Unit]',
    'Description=Finder: looks for new failures every hour (#2933)',
    '',
    '[Timer]',
    'OnCalendar=hourly',
    'RandomizedDelaySec=5min',
    '',
    '[Install]',
    'WantedBy=timers.target',
  ]
  return {
    [`${UNIT}.service`]: `${service.join('\n')}\n`,
    [`${UNIT}.timer`]: `${timer.join('\n')}\n`,
  }
}

/** One that is there stays at its commit: only `update` moves it. */
async function cloned(checkout: string) {
  if (existsSync(checkout)) return
  await run('git', ['clone', '--quiet', REPOSITORY, checkout])
  await run('pnpm', ['install', '--frozen-lockfile'], { cwd: checkout })
}

async function install(state: State, say: (line: string) => void) {
  await Promise.all([ownFolder(state.folder), state.at('repo')].map(cloned))
  const folder = join(homedir(), '.config', 'systemd', 'user')
  mkdirSync(folder, { recursive: true })
  for (const [name, text] of Object.entries(units(state.folder)))
    writeFileSync(join(folder, name), text)
  await run('systemctl', ['--user', 'daemon-reload'])
  say(
    `installed and off. To turn it on: systemctl --user enable --now ${UNIT}.timer`,
  )
}

const ownCode = (state: State) =>
  new Workspace(ownFolder(state.folder), makeGitHub().token)

async function update(state: State, commit: string | undefined) {
  const own = ownCode(state)
  if (commit === undefined) return coming(own)
  const release = state.lock()
  if (release === null) throw new Error('a run is on')
  try {
    return { now: await moveTo(own, commit) }
  } finally {
    release()
  }
}

/** The owner's desktop hears of a run that failed; the site hears nothing. */
const warnDesktop = () =>
  run('notify-send', ['Finder', 'The failure routine failed: see its status'], {
    timeoutMs: 5000,
  }).catch(() => undefined)

if (import.meta.main) {
  const state = new State(FOLDER)
  const say = (line: string) => console.log(line)
  const world = () => realWorld(state)
  const commands: Record<string, () => Promise<number>> = {
    run: async () => {
      const [exit, late] = await Promise.all([
        runRoutine(world(), say),
        behind(ownCode(state)).catch(() => null),
      ])
      if (late) say(`${late} commits behind: pnpm failures:routine update`)
      if (exit !== 0) await warnDesktop()
      return exit
    },
    pause: async () => {
      state.pause()
      return 0
    },
    resume: async () => {
      state.resume()
      return 0
    },
    status: async () => {
      const jobs = state
        .jobs()
        .map(({ failure, phase, pr, tries }) => ({ failure, phase, pr, tries }))
      const { paused } = state
      const late = await behind(ownCode(state)).catch(() => null)
      say(
        JSON.stringify(
          { paused, behind: late, last: state.last(), jobs },
          null,
          2,
        ),
      )
      return 0
    },
    update: async () => {
      say(JSON.stringify(await update(state, process.argv[3]), null, 2))
      return 0
    },
    install: async () => {
      await install(state, say)
      return 0
    },
    clean: async () => {
      const release = state.lock()
      if (release === null) return 0
      try {
        await clean(world())
      } finally {
        release()
      }
      return 0
    },
  }
  const command = commands[process.argv[2] ?? '']
  if (command === undefined) {
    console.error(`pnpm failures:routine ${Object.keys(commands).join('|')}`)
    process.exitCode = 2
  } else
    process.exitCode = await command().catch((error: unknown) => {
      console.error(`failed: see ${state.keepError(null, error)}`)
      return 1
    })
}
