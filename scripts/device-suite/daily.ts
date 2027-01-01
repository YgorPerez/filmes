// The daily run of the fixed device suite (#5891, #5898): one free TV and the
// Redmi, each with the last released version against `master`. A regression is
// repeated once; a confirmed one opens an issue and holds the APK release
// (`daily-issue.ts`). A run that did not happen or stopped is reported as such.
// What is left of a device's 30 minutes goes to a few starts with real sources,
// which only inform (`real-sources.ts`, #5901).
//
//   node scripts/device-suite/daily.ts \
//     --base-apk release.apk --base-commit <the commit of the release> \
//     --candidate-apk master.apk --candidate-commit <a commit of master> \
//     --clip-url http://192.168.1.10:5181/clip.mp4 [--out daily.json]
//
// The APKs are the lab app of those two commits (`pnpm run apk:lab`). It exits
// with 0 when both devices were measured, 1 on a confirmed regression and 2
// when a device was not measured to the end or the issue could not be written.

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  blockingIn,
  sameMeasurement,
  settle,
  waitingIn,
  type DailyBuilds,
  type DailyCommit,
  type IssueOutcome,
  type Measurement,
  type Regression,
  type RegressionIssues,
} from './daily-issue.ts'
import { buildsFor, worldHere } from './daily-world.ts'
import { failureKind } from './failure-kind.ts'
import {
  recordRealSources,
  type RealSourcesRecord,
  type RealSourcesRunner,
} from './real-sources.ts'
import type { SuiteRunReport } from './runner.ts'
import type { DeviceId, DeviceRunResult } from './schema.ts'

export type { DailyBuilds } from './daily-issue.ts'

export const DAILY_TVS = ['tcl', 'firestick', 'firestick2'] as const
export const DAILY_PHONE = 'redmi'
export const DEVICE_MINUTES = 30
/** A device's 30 minutes hold a run and the repeat of a regression. */
export const RUN_MINUTES = DEVICE_MINUTES / 2

/** What the day reads of a run; the whole report goes along. */
export type SuiteReport = Pick<SuiteRunReport, 'results'> &
  Partial<Pick<SuiteRunReport, 'timings'>>

export type Measured =
  | { readonly report: SuiteReport; readonly deviceMinutes?: number }
  | { readonly status: 'not_run' | 'interrupted'; readonly reason: string }

export type DailyTarget = DeviceId | 'tv'

export type CancelledPreviousRun = {
  readonly id: string
  readonly device: DailyTarget
  readonly status: 'not_run' | 'interrupted'
  readonly reason: string
}

export type DailyWorld = {
  now: () => Date
  /** Why a device cannot be taken now: a person or the queue comes first. */
  unavailable: (device: DeviceId) => Promise<string | null>
  /** Cancel any still-open previous-day daily suite request for `target`
   * before queuing today's run (#5898). */
  cancelPrevious?: (
    target: DailyTarget,
    today: string,
  ) => Promise<readonly CancelledPreviousRun[]>
  measure: (
    target: DailyTarget,
    builds: DailyBuilds,
    minutes: number,
  ) => Promise<Measured>
  /** What `master` has and the release does not. */
  commits: (builds: DailyBuilds) => Promise<readonly DailyCommit[]>
  issues: RegressionIssues
  /** Opens a few titles with real sources. Without it the day has none. */
  realSources?: RealSourcesRunner
}

export type DailyRun = {
  readonly kind: 'tv' | 'phone'
  /** Null when no TV was free. */
  readonly device: DeviceId | null
  readonly outcome:
    | 'passed'
    | 'regressed'
    /** Worse in the first run only. */
    | 'unconfirmed'
    | 'inconclusive'
    | 'interrupted'
    | 'not_run'
  readonly reason: string
  readonly regressions: readonly Regression[]
  readonly attempts: readonly Measured[]
}

export type DailyReport = {
  readonly date: string
  readonly builds: DailyBuilds
  readonly runs: readonly DailyRun[]
  readonly cancelledPrevious?: readonly CancelledPreviousRun[]
  readonly issue: IssueOutcome
  /** Informative: no verdict, issue or exit code reads it (#5901). */
  readonly realSources?: readonly RealSourcesRecord[]
}

const notRun = (
  kind: DailyRun['kind'],
  device: DeviceId | null,
  reason: string,
): DailyRun => ({
  kind,
  device,
  outcome: 'not_run',
  reason,
  regressions: [],
  attempts: [],
})

type Read = Pick<DailyRun, 'reason'> & {
  outcome: Exclude<DailyRun['outcome'], 'unconfirmed'>
}

/** What one run of the suite says. */
function readRun(measured: Measured): Read {
  if ('status' in measured)
    return { outcome: measured.status, reason: measured.reason }
  const { results } = measured.report
  const first = results[0]
  if (first === undefined) return { outcome: 'not_run', reason: 'no_results' }
  // A run stops as a whole: every result has its status and its reason.
  if (first.status !== 'completed')
    return { outcome: first.status, reason: first.reason }
  const by = (verdict: DeviceRunResult['verdict']) =>
    results.find((result) => result.verdict === verdict)
  const said = by('regressed') ?? by('inconclusive') ?? by('not_run') ?? first
  return { outcome: said.verdict, reason: said.reason }
}

const measurementOf = (
  device: DeviceId,
  { flow, metric }: DeviceRunResult,
): Measurement => ({ device, flow, metric })

const resultsOf = (measured: Measured, verdict: DeviceRunResult['verdict']) =>
  'report' in measured
    ? measured.report.results.filter((result) => result.verdict === verdict)
    : []

/** The metrics that got worse in both runs. */
function confirmedBy(
  device: DeviceId,
  first: Measured,
  repeat: Measured,
): Regression[] {
  const again = resultsOf(repeat, 'regressed')
  return resultsOf(first, 'regressed').flatMap((result) => {
    const second = again.find(
      ({ flow, metric }) => flow === result.flow && metric === result.metric,
    )
    return second === undefined
      ? []
      : [
          {
            ...measurementOf(device, result),
            model: result.device.model,
            runs: [result, second],
          },
        ]
  })
}

function reportedDeviceId(
  target: DailyTarget,
  measured: Measured,
): DeviceId | null {
  if ('report' in measured) {
    const id = measured.report.results[0]?.device.id
    if (id !== undefined) return id
  }
  return target === 'tv' ? null : target
}

async function measureDevice(
  world: DailyWorld,
  builds: DailyBuilds,
  kind: DailyRun['kind'],
  target: DailyTarget,
): Promise<DailyRun> {
  const measure = async (
    which: DailyTarget,
    minutes = RUN_MINUTES,
  ): Promise<Measured> => {
    if (minutes < 1)
      return { status: 'not_run', reason: 'device_budget_exhausted' }
    try {
      return await world.measure(which, builds, minutes)
    } catch (error) {
      return { status: 'not_run', reason: failureKind(error) }
    }
  }
  const first = await measure(target)
  const device = reportedDeviceId(target, first)
  const run = readRun(first)
  if (run.outcome !== 'regressed' || device === null)
    return { kind, device, ...run, regressions: [], attempts: [first] }

  const repeat = await measure(
    device,
    Math.min(RUN_MINUTES, Math.floor(DEVICE_MINUTES - minutesOf(first))),
  )
  const attempts = [first, repeat]
  const regressions = confirmedBy(device, first, repeat)
  if (regressions.length > 0)
    return {
      kind,
      device,
      outcome: 'regressed',
      reason: 'confirmed_by_a_repeat',
      regressions,
      attempts,
    }
  const { outcome, reason } = readRun(repeat)
  return {
    kind,
    device,
    outcome: 'unconfirmed',
    reason:
      outcome === 'passed' || outcome === 'regressed'
        ? 'repeat_did_not_regress'
        : `repeat_${outcome}: ${reason}`,
    regressions: [],
    attempts,
  }
}

/** The TVs in the order to try: the ones with a regression that waits for a
 * fix, and then a different one first each day. */
function tvOrder(date: Date, waiting: readonly Measurement[]): DeviceId[] {
  const day = Math.floor(date.getTime() / 86_400_000) % DAILY_TVS.length
  const turn = [...DAILY_TVS.slice(day), ...DAILY_TVS.slice(0, day)]
  const waits = (tv: DeviceId) => waiting.some(({ device }) => device === tv)
  return [...turn.filter(waits), ...turn.filter((tv) => !waits(tv))]
}

/** Why a device cannot be taken; one that does not say is not taken. */
async function whyNot(world: DailyWorld, device: DeviceId) {
  try {
    return await world.unavailable(device)
  } catch (error) {
    return failureKind(error)
  }
}

function isBusyReason(why: string): boolean {
  return why === 'person' || why === 'queue'
}

async function measureTv(
  world: DailyWorld,
  builds: DailyBuilds,
  order: readonly DeviceId[],
): Promise<DailyRun> {
  const reasons: string[] = []
  let anyBusy = false
  for (const tv of order) {
    const why = await whyNot(world, tv)
    if (why === null) return measureDevice(world, builds, 'tv', tv)
    if (isBusyReason(why)) anyBusy = true
    reasons.push(`${tv}: ${why}`)
  }
  if (anyBusy) {
    // At least one TV is reachable but busy right now: queue on the `"tv"`
    // pool for idle hours instead of bailing out immediately (#5898).
    return measureDevice(world, builds, 'tv', 'tv')
  }
  return notRun('tv', null, `no_tv_available (${reasons.join(', ')})`)
}

async function measurePhone(
  world: DailyWorld,
  builds: DailyBuilds,
): Promise<DailyRun> {
  const why = await whyNot(world, DAILY_PHONE)
  if (why === null || isBusyReason(why)) {
    return measureDevice(world, builds, 'phone', DAILY_PHONE)
  }
  return notRun('phone', DAILY_PHONE, why)
}

/** What passed in a run of the day and got worse in none. */
function passedIn({ device, attempts }: DailyRun): Measurement[] {
  if (device === null) return []
  const of = (verdict: DeviceRunResult['verdict']) =>
    attempts
      .flatMap((attempt) => resultsOf(attempt, verdict))
      .map((result) => measurementOf(device, result))
  const worse = of('regressed')
  return of('passed').filter(
    (item) => !worse.some((other) => sameMeasurement(item, other)),
  )
}

/** The TVs an open issue waits for. Without an answer the day still measures,
 * in the order of the day, and the end says that GitHub failed. */
async function waitingNow({ issues }: DailyWorld): Promise<Measurement[]> {
  try {
    const blocking = blockingIn(await issues.list())
    return blocking === undefined ? [] : waitingIn(blocking)
  } catch (error) {
    console.error(`device-suite daily: open issues: ${failureKind(error)}`)
    return []
  }
}

async function cancelStaleRequests(
  world: DailyWorld,
  target: DailyTarget,
  today: string,
): Promise<readonly CancelledPreviousRun[]> {
  if (!world.cancelPrevious) return []
  try {
    return await world.cancelPrevious(target, today)
  } catch (error) {
    console.error(
      `device-suite daily: cancel previous ${target}: ${failureKind(error)}`,
    )
    return []
  }
}

/** The device time of an attempt; one that does not say took all it could. */
function minutesOf(attempt: Measured): number {
  const ms = 'report' in attempt ? attempt.report.timings?.totalMs : undefined
  const elapsed = 'report' in attempt ? attempt.deviceMinutes : undefined
  return Math.max(
    elapsed ?? 0,
    typeof ms === 'number' && ms >= 0 ? ms / 60_000 : (elapsed ?? RUN_MINUTES),
  )
}

function suiteCompleted({ attempts }: DailyRun): boolean {
  const last = attempts.at(-1)
  return (
    last !== undefined &&
    'report' in last &&
    last.report.results[0]?.status === 'completed'
  )
}

/** The starts with real sources, one device after the other, in what the fixed
 * suite left of its minutes. */
async function startRealSources(
  { realSources }: DailyWorld,
  runs: readonly DailyRun[],
): Promise<Pick<DailyReport, 'realSources'>> {
  if (realSources === undefined) return {}
  const records: RealSourcesRecord[] = []
  for (const run of runs) {
    const used = run.attempts.reduce((sum, one) => sum + minutesOf(one), 0)
    records.push(
      await recordRealSources(realSources, {
        device: run.device,
        suiteCompleted: suiteCompleted(run),
        minutesLeft: DEVICE_MINUTES - used,
      }),
    )
  }
  return { realSources: records }
}

/** One day: cancel stale previous-day requests, run the devices one after the
 * other since they share the network the clips come from, and then the issue.
 * The starts with real sources come last, when the day is already decided. */
export async function runDaily(
  world: DailyWorld,
  builds: DailyBuilds,
  mode: 'probe' | 'idle' = 'probe',
): Promise<DailyReport> {
  const now = world.now()
  const date = now.toISOString().slice(0, 10)
  if (builds.base.commit === builds.candidate.commit) {
    const reason = 'master_is_the_release'
    const none = [
      notRun('tv', null, reason),
      notRun('phone', DAILY_PHONE, reason),
    ]
    return {
      date,
      builds,
      runs: none,
      issue: { action: 'none' },
      ...(await startRealSources(world, none)),
    }
  }
  const cancelledTv = await cancelStaleRequests(world, 'tv', date)
  const tv =
    mode === 'idle'
      ? await measureDevice(world, builds, 'tv', 'tv')
      : await measureTv(world, builds, tvOrder(now, await waitingNow(world)))
  const cancelledPhone = await cancelStaleRequests(world, DAILY_PHONE, date)
  const phone =
    mode === 'idle'
      ? await measureDevice(world, builds, 'phone', DAILY_PHONE)
      : await measurePhone(world, builds)
  const cancelledPrevious = [...cancelledTv, ...cancelledPhone]
  const runs = [tv, phone]
  const issue = await settle(world.issues, {
    date,
    builds,
    confirmed: runs.flatMap(({ regressions }) => regressions),
    passed: runs.flatMap(passedIn),
    commits: () => world.commits(builds),
  }).catch((error: unknown): IssueOutcome => ({
    action: 'failed',
    reason: failureKind(error),
  }))
  return {
    date,
    builds,
    runs,
    ...(cancelledPrevious.length > 0 ? { cancelledPrevious } : {}),
    issue,
    ...(await startRealSources(world, runs)),
  }
}

export function dailyExitCode({
  runs,
  issue,
}: Pick<DailyReport, 'runs' | 'issue'>): 0 | 1 | 2 {
  if (issue.action === 'failed') return 2
  if (runs.some(({ outcome }) => outcome === 'regressed')) return 1
  // Until its noise is calibrated (#5895), a device only informs.
  const whole = ['repeat_did_not_regress', 'uncalibrated_device_noise']
  return runs.every(
    ({ outcome, reason }) => outcome === 'passed' || whole.includes(reason),
  )
    ? 0
    : 2
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        'base-apk': { type: 'string' },
        'base-commit': { type: 'string' },
        'candidate-apk': { type: 'string' },
        'candidate-commit': { type: 'string' },
        'clip-url': { type: 'string' },
        out: { type: 'string' },
      },
    })
    const given = (name: Exclude<keyof typeof values, 'out'>) => {
      const value = values[name]
      if (!value) throw new Error(`--${name} is required`)
      return value
    }
    const apks = {
      base: resolve(given('base-apk')),
      candidate: resolve(given('candidate-apk')),
    }
    const clipUrl = given('clip-url')
    const builds = await buildsFor(
      given('base-commit'),
      given('candidate-commit'),
    )
    const report = await runDaily(worldHere({ apks, clipUrl }), builds)
    const json = JSON.stringify(report, null, 2)
    if (values.out) writeFileSync(resolve(values.out), `${json}\n`)
    console.log(json)
    process.exitCode = dailyExitCode(report)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`device-suite daily: ${message}`)
    process.exitCode = 2
  }
}
