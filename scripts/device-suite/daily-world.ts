// What the daily run reaches (#5898): the devices through the `devq` queue,
// the commits through git, the last release through the site and the issue
// through `gh`, as the owner's account whatever account `gh` is on.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  REGRESSION_LABEL,
  REGRESSION_TITLE,
  type DailyBuilds,
  type RegressionIssue,
  type RegressionIssues,
} from './daily-issue.ts'
import type { DailyWorld, Measured, SuiteReport } from './daily.ts'
import {
  buildSuiteRequest,
  createDevqSession,
  DEVQ_EXIT,
  runCommand,
  type CommandRunner,
} from './devq.ts'
import { validateDeviceResult, type DeviceId } from './schema.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')
const OWNER = 'YgorPerez'
const REPO = `${OWNER}/filmes`
const RELEASED = 'https://finder.temestudo.cloud/android/estavel/versions.json'
/** The keeper reads the name in a command line. */
const APK_NAME = /^[A-Za-z0-9._-]+\.apk$/

/** How `devq wait` ends. */
const WAIT = { DONE: 0, FAILED: 10, RETURNED: 11, CANCELLED: 12, LIMIT: 13 }
/** How long a request waits for its turn, and then how long one that began
 * may still take. */
const TURN = '3h'
const LAST_RUN = '1h'

export type Apks = { readonly base: string; readonly candidate: string }
export type Version = { readonly code: number; readonly name: string }

/** A command that failed, by its exit code: what it said may be private. */
class CommandError extends Error {
  readonly code: number
  constructor(command: string, code: number) {
    super(`${command} exited ${code}`)
    this.name = 'CommandError'
    this.code = code
  }
}

const answering =
  (run: CommandRunner) =>
  async (
    file: string,
    args: readonly string[],
    env?: NodeJS.ProcessEnv,
  ): Promise<string> => {
    const { exitCode, stdout } = await run(file, args, env)
    if (exitCode !== 0) throw new CommandError(`${file} ${args[0]}`, exitCode)
    return stdout.trim()
  }

/** A file that is there only while `task` runs. */
async function withFile<A>(
  name: string,
  text: string,
  task: (path: string) => Promise<A>,
): Promise<A> {
  const folder = mkdtempSync(join(tmpdir(), 'device-suite-'))
  try {
    const path = join(folder, name)
    writeFileSync(path, text)
    return await task(path)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The report a keeper sent back, when it is of this device and these builds. */
export function readReport(
  value: unknown,
  device: DeviceId,
  { base, candidate }: DailyBuilds,
): SuiteReport | null {
  if (typeof value !== 'object' || value === null) return null
  const { results } = value as { results?: unknown }
  if (!Array.isArray(results) || results.length === 0) return null
  const ours = results.every((item: unknown) => {
    const read = validateDeviceResult(item)
    return (
      read.ok &&
      read.value.device.id === device &&
      read.value.builds.base.id === base.id &&
      read.value.builds.candidate.id === candidate.id
    )
  })
  return ours ? (value as SuiteReport) : null
}

function resultIn(output: string): unknown {
  try {
    return (JSON.parse(output) as { result?: unknown }).result
  } catch {
    // Not a request: the exit code says what became of it.
    return undefined
  }
}

const WITHOUT_REPORT = new Map<number, Measured>([
  [WAIT.DONE, { status: 'not_run', reason: 'result_not_in_the_suite_format' }],
  [WAIT.FAILED, { status: 'interrupted', reason: 'request_failed' }],
  [WAIT.RETURNED, { status: 'not_run', reason: 'request_returned' }],
  [WAIT.CANCELLED, { status: 'not_run', reason: 'request_cancelled' }],
  [WAIT.LIMIT, { status: 'interrupted', reason: 'no_result_in_time' }],
])

/** The devices, through the queue alone. */
export function devicesOver(
  run: CommandRunner,
  { apks, clipUrl }: { readonly apks: Apks; readonly clipUrl: string },
): Pick<DailyWorld, 'unavailable' | 'measure'> {
  const names = [basename(apks.base), basename(apks.candidate)] as const
  if (names[0] === names[1])
    throw new Error('the two APKs need different file names')
  if (!names.every((name) => APK_NAME.test(name)))
    throw new Error('an APK name may have only letters, digits, ".", "_", "-"')
  const answer = answering(run)

  const submit = async (
    device: DeviceId,
    builds: DailyBuilds,
    minutes: number,
  ) => {
    const request = buildSuiteRequest({
      device,
      requester: 'filmes, daily device suite',
      purpose: `daily run: ${builds.base.id} against ${builds.candidate.id}`,
      baseApkPath: names[0],
      candidateApkPath: names[1],
      baseId: builds.base.id,
      candidateId: builds.candidate.id,
      clipUrl,
      minutes,
      maxMinutes: minutes,
      urgency: 'idle',
    })
    const text = JSON.stringify({
      ...request,
      measure: [
        ...request.measure,
        'the JSON the script prints, whole and unchanged, as the result; the request is done also when it says regressed',
      ],
    })
    const said = await withFile('request.json', text, (path) =>
      answer('devq', [
        'submit',
        path,
        '--file',
        apks.base,
        '--file',
        apks.candidate,
      ]),
    )
    const id = /^\d+$/m.exec(said)?.[0]
    if (id === undefined) throw new Error('devq submit printed no id')
    return id
  }

  return {
    async unavailable(device) {
      const session = createDevqSession({ device, runCommand: run })
      const { state } = await session.checkInUse()
      if (state === 'human') return 'person'
      if (state === 'busy') return 'queue'
      if (state === 'unreachable') return 'unreachable'
      const open = JSON.parse(
        await answer('devq', ['list', '--device', device, '--json']),
      ) as unknown[]
      return open.length > 0 ? 'queue' : null
    },
    async measure(device, builds, minutes) {
      const id = await submit(device, builds, minutes)
      let ended = await run('devq', ['wait', id, '--limit', TURN])
      if (ended.exitCode === WAIT.LIMIT) {
        // Only a request that no keeper took can be withdrawn.
        const { exitCode } = await run('devq', [
          'cancel',
          id,
          '--reason',
          'the day had no idle time for it',
        ])
        if (exitCode === DEVQ_EXIT.OK)
          return { status: 'not_run', reason: 'no_idle_time' }
        ended = await run('devq', ['wait', id, '--limit', LAST_RUN])
      }
      const report = readReport(resultIn(ended.stdout), device, builds)
      if (report !== null) return { report }
      return (
        WITHOUT_REPORT.get(ended.exitCode) ?? {
          status: 'not_run',
          reason: `devq_wait_exit_${ended.exitCode}`,
        }
      )
    },
  }
}

type Listed = {
  number: number
  title: string
  body: string
  state: string
  stateReason: string | null
  labels: { name: string }[]
}

/** The issues, by their label and, for one whose label the Owner took off, by
 * their title. */
export function issuesOver(run: CommandRunner): RegressionIssues {
  const answer = answering(run)
  const gh = async (...args: string[]) => {
    const token = await answer('gh', ['auth', 'token', '--user', OWNER])
    return answer('gh', [...args, '-R', REPO], {
      ...process.env,
      GH_TOKEN: token,
      NO_COLOR: '1',
    })
  }
  const find = async (...by: string[]) =>
    JSON.parse(
      await gh(
        'issue',
        'list',
        ...by,
        '--state',
        'all',
        '--limit',
        '1000',
        '--json',
        'number,title,body,state,stateReason,labels',
      ),
    ) as Listed[]
  return {
    async list() {
      const labelled = await find('--label', REGRESSION_LABEL)
      const titled = await find(
        '--author',
        OWNER,
        '--search',
        `"${REGRESSION_TITLE}" in:title`,
      )
      const all = new Map(
        [
          ...titled.filter((one) => one.title === REGRESSION_TITLE),
          ...labelled,
        ].map((one) => [one.number, one]),
      )
      return [...all.values()].map(
        ({ number, title, body, state, stateReason, labels }) => ({
          number,
          title,
          body,
          state: state === 'OPEN' ? 'open' : 'closed',
          released:
            stateReason === 'NOT_PLANNED' ||
            !labels.some(({ name }) => name === REGRESSION_LABEL),
        }),
      ) satisfies RegressionIssue[]
    },
    async open(title, body) {
      // `gh issue create` fails on a label the repository does not have.
      await gh(
        'label',
        'create',
        REGRESSION_LABEL,
        '--force',
        '--color',
        'B60205',
        '--description',
        'Confirmed by the daily device run: the APK release waits',
      )
      const url = await withFile('issue.md', body, (path) =>
        gh(
          'issue',
          'create',
          '--title',
          title,
          '--label',
          REGRESSION_LABEL,
          '--body-file',
          path,
        ),
      )
      const number = Number(/\/issues\/(\d+)$/.exec(url)?.[1])
      if (!Number.isInteger(number))
        throw new Error('gh issue create printed no issue')
      return number
    },
    async update(number, body) {
      await withFile('issue.md', body, (path) =>
        gh('issue', 'edit', String(number), '--body-file', path),
      )
    },
    async close(number, comment) {
      await gh(
        'issue',
        'close',
        String(number),
        '--reason',
        'completed',
        '--comment',
        comment,
      )
    },
  }
}

const gitOver = (run: CommandRunner) => {
  const answer = answering(run)
  return (...args: string[]) => answer('git', ['-C', ROOT, ...args])
}

export const commitsOver =
  (run: CommandRunner): DailyWorld['commits'] =>
  async ({ base, candidate }) => {
    const log = await gitOver(run)(
      'log',
      '--no-merges',
      '--format=%H%x09%s',
      `${base.commit}..${candidate.commit}`,
    )
    return log
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [sha = '', ...subject] = line.split('\t')
        return { sha, subject: subject.join(' ') }
      })
  }

async function releasedNow(): Promise<Version> {
  const answer = await fetch(RELEASED, { cache: 'no-store' })
  if (!answer.ok) throw new Error(`the site answered ${answer.status}`)
  return ((await answer.json()) as Version[])[0]!
}

/** The two builds of the day, once the commits are what they should be: the
 * first has the version `estavel` has, and the second is on `master`, after it. */
export async function buildsFor(
  baseCommit: string,
  candidateCommit: string,
  run: CommandRunner = runCommand,
  released: () => Promise<Version> = releasedNow,
): Promise<DailyBuilds> {
  const git = gitOver(run)
  await git('fetch', '-q', 'origin', 'master')
  const full = (commit: string) =>
    git('rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`)
  const [base, candidate] = [
    await full(baseCommit),
    await full(candidateCommit),
  ]
  const inside = async (commit: string, of: string) => {
    const args = ['-C', ROOT, 'merge-base', '--is-ancestor', commit, of]
    return (await run('git', args)).exitCode === 0
  }
  if (!(await inside(candidate, 'origin/master')))
    throw new Error('the candidate commit is not on master')
  if (!(await inside(base, candidate)))
    throw new Error('the candidate commit does not have the release')
  const last = await released()
  const { code } = JSON.parse(
    await git('show', `${base}:packages/finder/app-version.json`),
  ) as Version
  if (code !== last.code)
    throw new Error(
      `the base commit has version ${code}, and the last release is ${last.code}`,
    )
  return {
    base: { id: `finder-${last.name}`, commit: base },
    candidate: { id: `master-${candidate.slice(0, 9)}`, commit: candidate },
  }
}

export const worldHere = (options: {
  readonly apks: Apks
  readonly clipUrl: string
}): DailyWorld => ({
  now: () => new Date(),
  ...devicesOver(runCommand, options),
  commits: commitsOver(runCommand),
  issues: issuesOver(runCommand),
})
