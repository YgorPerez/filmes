// What the daily run reaches (#5898): the devices through the `devq` queue,
// the commits through git, the last release through the site and the issue
// through `gh`, as the owner's account whatever account `gh` is on.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { inspectLabApk } from '../lab-apk-check.ts'
import {
  REGRESSION_LABEL,
  REGRESSION_TITLE,
  type DailyBuilds,
  type RegressionIssue,
  type RegressionIssues,
} from './daily-issue.ts'
import type {
  CancelledPreviousRun,
  DailyTarget,
  DailyWorld,
  Measured,
  SuiteReport,
} from './daily.ts'
import { getDeviceProfile, isDeviceId } from './devices.ts'
import {
  buildSuiteRequest,
  createDevqSession,
  DEVQ_EXIT,
  FIRE_TV_DEFAULT_RELAYS,
  runCommand,
  type CommandRunner,
} from './devq.ts'
import type { ApkInspector } from './preflight.ts'
import { buildRealSourcesRequest } from './real-sources-request.ts'
import type { NoStarts } from './real-sources.ts'
import { validateDeviceResult } from './schema.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')
const OWNER = 'YgorPerez'
const REPO = `${OWNER}/filmes`
const RELEASED = 'https://finder.temestudo.cloud/android/estavel/versions.json'
/** Requester string identifying daily fixed-suite requests in `devq`. */
export const DAILY_REQUESTER = 'filmes, daily device suite'
/** The keeper reads the name in a command line. */
const APK_NAME = /^[A-Za-z0-9._-]+\.apk$/

/** How `devq wait` ends. */
const WAIT = { DONE: 0, FAILED: 10, RETURNED: 11, CANCELLED: 12, LIMIT: 13 }
/** How long a request waits for its turn, and then how long one that began
 * may still take. */
const TURN = '3h'
const LAST_RUN = '1h'
/** The starts with real sources follow the fixed suite, so they wait less. */
const REAL_SOURCES_TURN = '1h'

export type Apks = { readonly base: string; readonly candidate: string }
export type Version = {
  readonly code: number
  readonly name: string
  readonly sourceSha256?: string
}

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

export async function withDailyFolder<A>(
  task: (folder: string) => Promise<A>,
): Promise<A> {
  const folder = mkdtempSync(join(tmpdir(), 'device-suite-'))
  try {
    return await task(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

function withFile<A>(
  name: string,
  text: string,
  task: (path: string) => Promise<A>,
): Promise<A> {
  return withDailyFolder((folder) => {
    const path = join(folder, name)
    writeFileSync(path, text)
    return task(path)
  })
}

/** The report a keeper sent back, when it is of this target (a concrete device
 * or any TV in the `"tv"` pool) and these builds. */
export function readReport(
  value: unknown,
  target: DailyTarget,
  { base, candidate }: DailyBuilds,
): SuiteReport | null {
  if (typeof value !== 'object' || value === null) return null
  const { results } = value as { results?: unknown }
  if (!Array.isArray(results) || results.length === 0) return null
  const first = validateDeviceResult(results[0])
  if (!first.ok) return null
  const reportedDevice = first.value.device.id
  if (reportedDevice === undefined) return null
  const targetMatches =
    target === 'tv'
      ? getDeviceProfile(reportedDevice).formFactor === 'tv'
      : reportedDevice === target
  if (!targetMatches) return null
  const ours = results.every((item: unknown) => {
    const read = validateDeviceResult(item)
    return (
      read.ok &&
      read.value.device.id === reportedDevice &&
      read.value.builds.base.id === base.id &&
      read.value.builds.base.commit === base.commit &&
      read.value.builds.candidate.commit === candidate.commit &&
      read.value.builds.candidate.id === candidate.id
    )
  })
  return ours ? (value as SuiteReport) : null
}

function requestIn(output: string) {
  try {
    return JSON.parse(output) as {
      result?: unknown
      run?: { started_at?: string }
      closed_at?: string
    }
  } catch {
    // Not a request: the exit code says what became of it.
    return undefined
  }
}

const WITHOUT_RESULT = new Map<number, NoStarts>([
  [WAIT.FAILED, { status: 'interrupted', reason: 'request_failed' }],
  [WAIT.RETURNED, { status: 'not_run', reason: 'request_returned' }],
  [WAIT.CANCELLED, { status: 'not_run', reason: 'request_cancelled' }],
  [WAIT.LIMIT, { status: 'interrupted', reason: 'no_result_in_time' }],
])
const WITHOUT_REPORT = new Map<number, Measured>([
  ...WITHOUT_RESULT,
  [WAIT.DONE, { status: 'not_run', reason: 'result_not_in_the_suite_format' }],
])

type QueuedRequest = {
  readonly id?: unknown
  readonly device?: unknown
  readonly requester?: unknown
  readonly suite?: unknown
  readonly purpose?: unknown
  readonly submitted_at?: unknown
  readonly progress?: unknown
  readonly created_at?: unknown
  readonly createdAt?: unknown
}

function requestDate(entry: QueuedRequest): string | null {
  for (const field of [entry.submitted_at, entry.created_at, entry.createdAt]) {
    if (typeof field === 'string') {
      const match = /^(\d{4}-\d{2}-\d{2})(?:$|[^0-9])/.exec(field.trim())
      if (match) return match[1]!
    }
  }
  if (typeof entry.purpose === 'string') {
    const match = /\((\d{4}-\d{2}-\d{2})\)/.exec(entry.purpose)
    if (match) return match[1]!
  }
  return null
}

function isTargetDevice(device: unknown, target: DailyTarget): boolean {
  if (typeof device !== 'string') return false
  if (target === 'tv') {
    return (
      device === 'tv' ||
      (isDeviceId(device) && getDeviceProfile(device).formFactor === 'tv')
    )
  }
  return device === target
}

function isDailySuiteRequest(entry: QueuedRequest): boolean {
  if (entry.requester === DAILY_REQUESTER) return true
  return (
    entry.suite === true &&
    typeof entry.purpose === 'string' &&
    entry.purpose.startsWith('daily run')
  )
}

function labApkError(
  label: 'base' | 'candidate',
  code: 'LAB_APK_INVALID' | 'LAB_APK_UNVERIFIED',
  detail: string,
): Error {
  return Object.assign(new Error(`${label} APK ${detail}`), { code })
}

function verified(
  label: 'base' | 'candidate',
  res: Awaited<ReturnType<ApkInspector>>,
) {
  if (res.status === 'fail') {
    throw labApkError(
      label,
      'LAB_APK_INVALID',
      `failed lab checks: ${res.reasons.join(', ')}`,
    )
  }
  if (res.status === 'unverified') {
    throw labApkError(
      label,
      'LAB_APK_UNVERIFIED',
      `could not be verified: ${res.reason}`,
    )
  }
  return res
}

export type DevicesOverOptions = {
  readonly apks: Apks
  readonly clipUrl: string
  readonly apkInspector?: ApkInspector
  readonly now?: () => Date
}

/** The devices, through the queue alone. */
export function devicesOver(
  run: CommandRunner,
  {
    apks,
    clipUrl,
    apkInspector = async (filePath) => inspectLabApk(filePath),
    now = () => new Date(),
  }: DevicesOverOptions,
): Pick<
  DailyWorld,
  'unavailable' | 'cancelPrevious' | 'measure' | 'realSources'
> {
  const names = [basename(apks.base), basename(apks.candidate)] as const
  if (names[0] === names[1])
    throw new Error('the two APKs need different file names')
  if (!names.every((name) => APK_NAME.test(name)))
    throw new Error('an APK name may have only letters, digits, ".", "_", "-"')
  const answer = answering(run)

  let verifiedApks: Promise<{ readonly candidateSha256: string }> | undefined
  const ensureLabApks = () => {
    if (!verifiedApks) {
      verifiedApks = (async () => {
        const [baseRes, candidateRes] = await Promise.all([
          apkInspector(apks.base),
          apkInspector(apks.candidate),
        ])
        verified('base', baseRes)
        return { candidateSha256: verified('candidate', candidateRes).sha256 }
      })()
    }
    return verifiedApks
  }

  const today = () => now().toISOString().slice(0, 10)

  /** Sends a request with its files, and gives its id. */
  const send = async (request: object, files: readonly string[] = []) => {
    const said = await withFile(
      'request.json',
      JSON.stringify(request),
      (path) =>
        answer('devq', [
          'submit',
          path,
          ...files.flatMap((file) => ['--file', file]),
        ]),
    )
    const id = /^\d+$/m.exec(said)?.[0]
    if (id === undefined) throw new Error('devq submit printed no id')
    return id
  }

  /** How a request ended, or `null` when it was withdrawn: it had no turn. */
  const endOf = async (id: string, turn: string) => {
    const ended = await run('devq', ['wait', id, '--limit', turn])
    if (ended.exitCode !== WAIT.LIMIT) return ended
    // Only a request that no keeper took can be withdrawn.
    const { exitCode } = await run('devq', [
      'cancel',
      id,
      '--reason',
      'the day had no idle time for it',
    ])
    if (exitCode === DEVQ_EXIT.OK) return null
    return run('devq', ['wait', id, '--limit', LAST_RUN])
  }

  const submit = async (
    target: DailyTarget,
    builds: DailyBuilds,
    minutes: number,
  ) => {
    const { candidateSha256 } = await ensureLabApks()
    const { script, only_this_device, ...request } = buildSuiteRequest({
      relayPorts: FIRE_TV_DEFAULT_RELAYS,
      device: target,
      onlyThisDevice: target !== 'tv',
      requester: DAILY_REQUESTER,
      purpose: `daily run (${today()}): ${builds.base.id} against ${builds.candidate.id}`,
      baseApkPath: names[0],
      candidateApkPath: names[1],
      candidateSha256,
      baseId: builds.base.id,
      candidateId: builds.candidate.id,
      clipUrl,
      minutes,
      maxMinutes: minutes,
      urgency: 'idle',
    })
    return send(
      {
        ...request,
        ...(only_this_device ? { only_this_device } : {}),
        steps: [
          'Use a prepared filmes checkout of the candidate commit with frontend built. Set DEVQ_DEVICE and DEVQ_REQUEST_ID to the claimed device and request number. Run from the directory containing both attached APKs, with FILMES pointing to the checkout.',
          `node "$FILMES"/${script} --fresh-fixture --request-id $DEVQ_REQUEST_ID --base-commit ${builds.base.commit} --candidate-commit ${builds.candidate.commit}`,
          `Keep the session open for the script. Stop on human activity, when the queue asks you to yield, or after ${minutes} minutes including setup and restoration. Restore the device and return the report.`,
        ],
        measure: [
          ...request.measure,
          'the JSON the script prints, whole and unchanged, as the result; the request is done also when it says regressed',
        ],
      },
      [apks.base, apks.candidate],
    )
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
    async cancelPrevious(target, today) {
      const listArgs =
        target === 'tv'
          ? ['list', '--json']
          : ['list', '--device', target, '--json']
      const open = JSON.parse(await answer('devq', listArgs)) as QueuedRequest[]
      const cancelled: CancelledPreviousRun[] = []
      for (const entry of open) {
        if (!isDailySuiteRequest(entry)) continue
        if (!isTargetDevice(entry.device, target)) continue
        const entryDate = requestDate(entry)
        if (entryDate === null || entryDate >= today) continue
        const id =
          typeof entry.id === 'number' || typeof entry.id === 'string'
            ? String(entry.id)
            : null
        if (!id) continue
        const { exitCode } = await run('devq', [
          'cancel',
          id,
          '--reason',
          'superseded by the next daily run',
        ])
        cancelled.push(
          exitCode === DEVQ_EXIT.OK && entry.progress == null
            ? {
                id,
                device: target,
                status: 'not_run',
                reason: 'cancelled_by_next_day',
              }
            : {
                id,
                device: target,
                status: 'interrupted',
                reason: 'superseded_while_running',
              },
        )
      }
      return cancelled
    },
    async measure(target, builds, minutes) {
      const id = await submit(target, builds, minutes)
      const ended = await endOf(id, TURN)
      if (ended === null) return { status: 'not_run', reason: 'no_idle_time' }
      const request = requestIn(ended.stdout)
      const report = readReport(request?.result, target, builds)
      if (report !== null) {
        const started = Date.parse(request?.run?.started_at ?? '')
        const closed = Date.parse(request?.closed_at ?? '')
        return closed > started
          ? { report, deviceMinutes: (closed - started) / 60_000 }
          : { report }
      }
      return (
        WITHOUT_REPORT.get(ended.exitCode) ?? {
          status: 'not_run',
          reason: `devq_wait_exit_${ended.exitCode}`,
        }
      )
    },
    async realSources(device, minutes) {
      const id = await send(
        buildRealSourcesRequest({
          device,
          minutes,
          requester: DAILY_REQUESTER,
          date: today(),
        }),
      )
      const ended = await endOf(id, REAL_SOURCES_TURN)
      if (ended === null) return { status: 'not_run', reason: 'no_idle_time' }
      const { exitCode, stdout } = ended
      if (exitCode === WAIT.DONE) return { result: requestIn(stdout)?.result }
      const without = WITHOUT_RESULT.get(exitCode)
      if (without === undefined) throw new CommandError('devq wait', exitCode)
      return without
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
    await answer('gh', ['auth', 'switch', '-u', OWNER])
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
  const answer = await fetch(RELEASED, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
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
  await answering(run)('gh', ['auth', 'switch', '-u', OWNER])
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

// The version number can span many commits. release.sh stamps the exact
// revision in the published source archive, whose digest is in versions.json.
async function publishedCommit(release: Version, run: CommandRunner) {
  return withDailyFolder(async (folder) => {
    const archive = join(folder, 'source.tar.gz')
    const answer = answering(run)
    await answer('curl', [
      '--fail',
      '--silent',
      '--max-time',
      '300',
      '--output',
      archive,
      new URL('source.tar.gz', RELEASED).href,
    ])
    const digest = (await answer('sha256sum', [archive])).split(' ')[0]
    if (!digest || digest !== release.sourceSha256)
      throw Object.assign(new Error(), { code: 'source_digest_mismatch' })
    const note = await answer('tar', ['-xOzf', archive, './ANDROID-RELEASE.md'])
    const commit = /\b[0-9a-f]{40}\b/.exec(note)?.[0]
    if (!commit)
      throw Object.assign(new Error(), { code: 'missing_release_commit' })
    return commit
  })
}

export async function prepareDaily(
  apks: Apks,
  run: CommandRunner = runCommand,
  released: () => Promise<Version> = releasedNow,
) {
  const release = await released()
  const base = await publishedCommit(release, run)
  const builds = await buildsFor(
    base,
    'origin/master',
    run,
    async () => release,
  )
  if (builds.base.commit !== builds.candidate.commit) {
    for (const role of ['base', 'candidate'] as const) {
      await answering(run)('bash', [
        join(import.meta.dirname, 'build-lab.sh'),
        builds[role].commit,
        apks[role],
      ])
    }
    if ((await released()).code !== release.code)
      throw Object.assign(new Error(), { code: 'release_changed' })
  }
  return builds
}
