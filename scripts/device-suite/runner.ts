// Multi-device fixed suite runner (#5894, #5896).
// Runs inside a keeper's `devq` session for firestick2, firestick, redmi and
// tcl: read-only preflight before any mutation, alternating AB/BA/AB schedule
// with minimal reinstalls, device-tailored flows (D-pad keys on Fire TV, touch
// on Redmi, player-only without screen capture on TCL), human-interruption
// stop, guaranteed restoration in `finally`, separate prepare/measure/restore
// timings, noise calibration gate, and `#5893`-validated paired verdicts.

import { LAB_PACKAGE } from '../lab-apk-check.ts'
import {
  buildHistoryKey,
  getDeviceProfile,
  type DeviceNoiseCalibration,
  type DeviceProfile,
} from './devices.ts'
import {
  DEVQ_EXIT,
  FIXED_SUITE_ID,
  LAB_ACTIVITY,
  type DeviceSession,
} from './devq.ts'
import {
  countFrames,
  parseGfxInfo,
  type ParsedFrame,
  parseLaunchTimeMs,
  parseMediaMetrics,
  parseMemInfoMiB,
  parsePlaybackLogs,
  parseTemperatureC,
} from './parsers.ts'
import {
  runPreflight,
  type ApkInspector,
  type MediaProbe,
  type PreflightIssue,
  type PreflightOutcome,
} from './preflight.ts'
import {
  METRIC_UNITS,
  PLANNED_PAIR_ORDERS,
  RESULT_SCHEMA_VERSION,
  validateDeviceResult,
  type BuildRef,
  type BuildRole,
  type BuildRun,
  type DeviceFlow,
  type DeviceId,
  type DeviceInfo,
  type DeviceMeasurementInput,
  type DeviceMetric,
  type DeviceRunResult,
  type MeasurementPair,
  type MetricUnit,
  type PairNumber,
  type RunStatus,
  type Verdict,
} from './schema.ts'
import { TargetMissing, waitForTarget, type ScreenTarget } from './screen.ts'
import { judgeDeviceRun, type JudgeDeviceRunOptions } from './verdict.ts'

export type Clock = {
  nowMs(): number
  sleep(ms: number): Promise<void>
}

export const defaultClock: Clock = {
  nowMs: () => Date.now(),
  sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}

export type ScheduledSlot = {
  readonly index: number
  readonly scope: 'control' | 'pair'
  readonly pair: PairNumber
  readonly role: BuildRole
}

export type ExecutedSlot = ScheduledSlot & {
  readonly installed: boolean
  readonly skippedInstall: boolean
  readonly status: 'measured' | 'interrupted' | 'spoiled' | 'failed'
}

export type PhaseTimings = {
  readonly prepareMs: number
  readonly measureMs: number
  readonly restoreMs: number
  readonly totalMs: number
}

export type RestorationReport = {
  readonly executed: boolean
  readonly verified: boolean
  readonly errors: readonly string[]
}

export type ExcludedMetric = {
  readonly metric: DeviceMetric
  readonly unit: MetricUnit
  readonly status: 'unsupported'
  readonly reason: string
}

export type SuiteRunOptions = {
  readonly session: DeviceSession
  readonly profile?: DeviceProfile
  readonly noiseCalibration?: DeviceNoiseCalibration
  readonly apkInspector: ApkInspector
  readonly mediaProbe?: MediaProbe
  readonly clock?: Clock
  readonly baseApkPath: string
  readonly candidateApkPath: string
  readonly builds: {
    readonly base: BuildRef
    readonly candidate: BuildRef
  }
  readonly clipUrl: string
  readonly flows?: readonly DeviceFlow[]
  readonly includeControls?: boolean
  readonly minLinkMBps?: number
  readonly minStorageMiB?: number
  readonly minApiLevel?: number
  readonly manageSession?: boolean
  readonly relayPorts?: readonly {
    readonly devicePort: number
    readonly hostPort: number
  }[]
  readonly initialInstalledSha256?: string | null
  readonly settleMs?: number
  readonly launchSettleMs?: number
  /** How long the first opening of a slot has to sign in, after a clear. */
  readonly signInSettleMs?: number
  readonly resetFixture?: () => Promise<void>
  /** Told the player's log lines when a flow ends without its measure. */
  readonly onMissed?: (flow: DeviceFlow, lines: readonly string[]) => void
  readonly profileSettleMs?: number
  readonly seekPollAttempts?: number
  readonly seekPollIntervalMs?: number
  readonly switchPollAttempts?: number
  readonly switchPollIntervalMs?: number
  readonly playbackWindowMs?: number
  /** Reads of the log for a picture that did not come in the window. */
  readonly picturePollAttempts?: number
  /** Device minutes the run may take. It stops before a build that, by the
   * longest one so far, would go over them (#5898). */
  readonly maxMinutes?: number
  readonly signal?: AbortSignal
}

export type SuiteRunReport = {
  readonly schemaVersion: typeof RESULT_SCHEMA_VERSION
  readonly suiteId: string
  readonly device: DeviceInfo & {
    readonly id: DeviceId
    readonly historyKey: string
    readonly apiLevel: number | null
  }
  readonly builds: {
    readonly base: BuildRef
    readonly candidate: BuildRef
  }
  readonly provisionalNoiseFloors: DeviceProfile['provisionalNoiseFloors']
  readonly noiseCalibration: DeviceNoiseCalibration
  readonly gating: boolean
  readonly preflight: PreflightOutcome
  readonly schedule: readonly ExecutedSlot[]
  readonly timings: PhaseTimings
  readonly restoration: RestorationReport
  readonly overallVerdict: Verdict
  readonly results: readonly DeviceRunResult[]
  readonly excludedMetrics: readonly ExcludedMetric[]
}

type MetricKey = `${DeviceFlow}:${DeviceMetric}`

function metricKey(flow: DeviceFlow, metric: DeviceMetric): MetricKey {
  return `${flow}:${metric}`
}

/** Plan the alternating build schedule (`base, candidate, candidate, base, base,
 * candidate`) so consecutive slots share one APK installation. */
export function planAlternatingSchedule(
  options: { readonly includeControls?: boolean } = {},
): ScheduledSlot[] {
  const slots: ScheduledSlot[] = []
  let index = 1
  if (options.includeControls) {
    for (const pair of [1, 2, 3] as const) {
      slots.push({ index: index++, scope: 'control', pair, role: 'base' })
    }
  }
  PLANNED_PAIR_ORDERS.forEach((order, idx) => {
    const pair = (idx + 1) as PairNumber
    for (const role of order) {
      slots.push({ index: index++, scope: 'pair', pair, role })
    }
  })
  return slots
}

function listSelectedMetrics(
  profile: DeviceProfile,
  flows: readonly DeviceFlow[],
): { readonly flow: DeviceFlow; readonly metric: DeviceMetric }[] {
  const list: { flow: DeviceFlow; metric: DeviceMetric }[] = []
  for (const flow of flows) {
    for (const metric of profile.flowMetrics[flow]) {
      list.push({ flow, metric })
    }
  }
  return list
}

function listExcludedMetrics(profile: DeviceProfile): ExcludedMetric[] {
  const list: ExcludedMetric[] = []
  for (const [metric, reason] of Object.entries(profile.unsupportedMetrics)) {
    if (!reason) continue
    const key = metric as DeviceMetric
    list.push({
      metric: key,
      unit: METRIC_UNITS[key],
      status: 'unsupported',
      reason,
    })
  }
  return list
}

function aggregateVerdict(results: readonly DeviceRunResult[]): Verdict {
  if (results.every((r) => r.verdict === 'not_run')) {
    return 'not_run'
  }
  if (results.some((r) => r.verdict === 'regressed')) return 'regressed'
  if (results.some((r) => r.verdict === 'inconclusive')) return 'inconclusive'
  return 'passed'
}

async function readTemperatureC(
  session: DeviceSession,
): Promise<number | null> {
  const thermal = await session.shell(
    'cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || true',
  )
  const fromThermal = parseTemperatureC(thermal.stdout)
  if (fromThermal !== null) return fromThermal
  const battery = await session.shell('dumpsys battery')
  return parseTemperatureC('', battery.stdout)
}

/** Redmi Note 11 Pro (1080 x 2400 upright, 2400 x 1080 landscape player).
 * These stay in one place; what moves with the content is in `ON_SCREEN`. */
const REDMI_TOUCH = {
  tabs: {
    today: { x: 108, y: 2250 },
    explore: { x: 324, y: 2250 },
    sessions: { x: 540, y: 2250 },
  },
  playerSeekAhead: { x: 1497, y: 540 },
} as const

/** Where the phone's tab bar starts. */
const TABS_TOP = 2161

const ON_SCREEN = {
  /** The one profile of the lab Casa. The tab Você says the same name. */
  profile: { name: 'profile', words: /^Bruno\b/, above: TABS_TOP },
  /** "Continuar assistindo" is a shelf, not the button. */
  play: {
    name: 'play button',
    words: /^(Assistir( neste celular)?|Continuar de \d.*)$/,
    above: TABS_TOP,
  },
  quality: { name: 'quality button', words: /^Qualidade: / },
  allSources: { name: 'all sources row', words: /^Ver todas as fontes/ },
  /** A source card starts with its resolution, or its number without one. */
  otherSource: {
    name: 'another source',
    words: /^(\d{2,4}p\b|[48]K\b|Qualidade não informada|Fonte \d)/,
    pickable: true,
  },
} as const satisfies Record<string, ScreenTarget>

/** A command, or a tap on what the screen says. */
type Step = string | ScreenTarget

type InputDriver = {
  readonly responseMetric: 'key_response' | 'touch_response'
  readonly timingLogTag: string
  /** Dismiss the lab app's "Quem está assistindo?" profile picker on launch. */
  readonly confirmProfileStep: Step
  readonly navigationSteps: readonly string[]
  readonly playToPictureSteps: readonly Step[]
  readonly seekSteps: readonly string[]
  readonly sourceSwitchSteps: readonly Step[]
  /** Resumes what `sourceSwitchSteps` paused, once the pick is found. */
  readonly playBeforePick?: string
  readonly backStep: string
  readonly logResponses: (
    logs: ReturnType<typeof parsePlaybackLogs>,
  ) => readonly number[]
}

const INPUT_DRIVERS: Readonly<Record<'key' | 'touch', InputDriver>> = {
  key: {
    responseMetric: 'key_response',
    timingLogTag: 'RingTiming:I',
    confirmProfileStep: 'input keyevent 23',
    // `RingTiming` logs a step between two posters of one row, and the first
    // shelf of the lab home has a single one (#5895). Right does nothing at the
    // end of a row, while left there opens the menu. Up goes back to the start.
    navigationSteps: [20, 22, 22, 20, 22, 22, 20, 22, 22, 19, 19, 19].map(
      (code) => `input keyevent ${code}`,
    ),
    // Open first card and press Play (DPAD_CENTER = 23).
    playToPictureSteps: ['input keyevent 23', 'input keyevent 23'],
    seekSteps: ['input keyevent 22', 'input keyevent 23'],
    // TV player bottom row (`PlayerControls.kt` / `ViewingActivity.kt`):
    // [back (-10s), toggle, forward (+10s), volume, quality, voice, subtitles, options].
    // 1. Ensure focus is on the bottom row and clamped at `back` (index 0).
    // 2. Move right 4 to `Qualidade` (index 4) and open its side panel.
    // 3. Move down to the last row (`Ver todas as fontes`) and open `Fonte`.
    // 4. Move up 1 from the playing source, which is the last row, and pick the
    //    one above it. The pick is its own step, so the mark goes right before it.
    sourceSwitchSteps: [
      'input keyevent 20; input keyevent 20; input keyevent 21; input keyevent 21; input keyevent 21; input keyevent 21; input keyevent 21; input keyevent 21; input keyevent 21',
      'input keyevent 22; input keyevent 22; input keyevent 22; input keyevent 22; input keyevent 23',
      'input keyevent 20; input keyevent 20; input keyevent 20; input keyevent 20; input keyevent 20; input keyevent 20; input keyevent 23',
      'input keyevent 19',
      'input keyevent 23',
    ],
    // Press BACK (4).
    backStep: 'input keyevent 4',
    logResponses: (logs) => logs.keyResponsesMs,
  },
  touch: {
    responseMetric: 'touch_response',
    timingLogTag: 'TouchTiming:I',
    confirmProfileStep: ON_SCREEN.profile,
    navigationSteps: [
      `input tap ${REDMI_TOUCH.tabs.explore.x} ${REDMI_TOUCH.tabs.explore.y}`,
      `input tap ${REDMI_TOUCH.tabs.sessions.x} ${REDMI_TOUCH.tabs.sessions.y}`,
      `input tap ${REDMI_TOUCH.tabs.today.x} ${REDMI_TOUCH.tabs.today.y}`,
      'input swipe 540 1700 540 800 100',
      'input swipe 540 800 540 1700 100',
    ],
    playToPictureSteps: [
      // The lit tab takes the page back to its top.
      `input tap ${REDMI_TOUCH.tabs.today.x} ${REDMI_TOUCH.tabs.today.y}`,
      ON_SCREEN.play,
    ],
    seekSteps: [
      // Play, over a film that plays, only shows the controls. A tap on the
      // picture hides them when they are there.
      'input keyevent 126',
      `input tap ${REDMI_TOUCH.playerSeekAhead.x} ${REDMI_TOUCH.playerSeekAhead.y}`,
    ],
    // Pausing shows the controls and holds the clock still: `uiautomator` reads
    // nothing while the film plays.
    sourceSwitchSteps: [
      'input keyevent 127',
      ON_SCREEN.quality,
      ON_SCREEN.allSources,
      ON_SCREEN.otherSource,
    ],
    playBeforePick: 'input keyevent 126',
    // The player lies down: 1080 px tall.
    backStep: 'input swipe 20 540 320 540 120',
    logResponses: (logs) => logs.touchResponsesMs,
  },
}

function asSampleList(value: number | null): readonly number[] {
  return value !== null ? [value] : []
}

/** The command of a step, once its target is on the screen. */
async function commandOf(
  session: DeviceSession,
  step: Step,
  clock: Clock,
  settleMs: number,
): Promise<string> {
  if (typeof step === 'string') return step
  const at = await waitForTarget(
    session,
    step,
    (ms) => clock.sleep(ms),
    settleMs,
  )
  return `input tap ${at.x} ${at.y}`
}

async function runSteps(
  session: DeviceSession,
  steps: readonly Step[],
  clock: Clock,
  betweenMs: number,
  finalWaitMs: number,
): Promise<void> {
  for (let i = 0; i < steps.length; i++) {
    await session.shell(await commandOf(session, steps[i]!, clock, betweenMs))
    await clock.sleep(i === steps.length - 1 ? finalWaitMs : betweenMs)
  }
}

const ANSWER_MS = 2_000
const ANSWERS_IN_A_ROW = 3
const SETTLE_LIMIT_MS = 120_000

/** Waits until the device answers at its usual pace. A TV that just woke or
 * installed the app took seconds per command for minutes (`devq` #568), and
 * that time always fell on the first build. */
async function settled(session: DeviceSession, clock: Clock): Promise<boolean> {
  const startedAt = clock.nowMs()
  let quick = 0
  while (clock.nowMs() - startedAt < SETTLE_LIMIT_MS) {
    const askedAt = clock.nowMs()
    await session.shell('true')
    quick = clock.nowMs() - askedAt < ANSWER_MS ? quick + 1 : 0
    if (quick === ANSWERS_IN_A_ROW) return true
    await clock.sleep(500)
  }
  return false
}

/** Runs `steps` and reads the frames after each one: the device keeps only the
 * last 120, a second at 120 Hz. The response to a step is its slowest frame
 * with input, since a median over the frames of an animation hides it. */
async function runStepsReadingFrames(
  session: DeviceSession,
  profile: DeviceProfile,
  steps: readonly string[],
  clock: Clock,
  settleMs: number,
) {
  const frames: ParsedFrame[] = []
  const responses: number[] = []
  let summary = parseGfxInfo('')
  let seenNs = 0
  for (const step of steps) {
    await session.shell(step)
    await clock.sleep(settleMs)
    const res = await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} framestats`)
    summary = parseGfxInfo(res.exitCode === 0 ? res.stdout : '', {
      refreshRateHz: profile.refreshRateHz,
    })
    const fresh = summary.frames.filter((frame) => frame.intendedNs > seenNs)
    frames.push(...fresh)
    seenNs = Math.max(seenNs, ...fresh.map((frame) => frame.intendedNs))
    const withInput = fresh.flatMap((frame) => frame.responseMs ?? [])
    if (withInput.length > 0) responses.push(Math.max(...withInput))
  }
  return { frames, responses, summary }
}

function sanitizeErrorReason(error: unknown): string {
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown }
  if (typeof code === 'number' && Number.isInteger(code)) {
    return `unexpected_device_error_exit_${code}`
  }
  if (typeof code === 'string' && /^[A-Za-z0-9_]+$/.test(code)) {
    return `unexpected_device_error_${code}`
  }
  if (typeof name === 'string' && /^[A-Za-z0-9_]+$/.test(name)) {
    return `unexpected_device_error_${name.toLowerCase()}`
  }
  return 'unexpected_device_error_unknown'
}

type FlowTimings = {
  readonly settleMs: number
  readonly launchSettleMs: number
  readonly profileSettleMs: number
  readonly seekPollAttempts: number
  readonly seekPollIntervalMs: number
  readonly switchPollAttempts: number
  readonly switchPollIntervalMs: number
  readonly playbackWindowMs: number
  readonly picturePollAttempts: number
}

type SlotState = {
  profileConfirmed: boolean
  playTriggerMonotonicMs: number | null
  playLogsHadStalls: boolean
  playHadMediaMetrics: boolean
  playerClosed: boolean
}

/** The player's own steps and the suite's marks: no title, link or account. */
function playerLines(log: string): readonly string[] {
  return log
    .split('\n')
    .filter((line) => /\b(?:FinderOpening|SUITE_MARK)\b/.test(line))
}

async function runFlowOnDevice(
  session: DeviceSession,
  profile: DeviceProfile,
  flow: DeviceFlow,
  clock: Clock,
  timings: FlowTimings,
  slotState: SlotState,
  onMissed: SuiteRunOptions['onMissed'],
): Promise<Partial<Record<DeviceMetric, readonly number[]>>> {
  const driver = INPUT_DRIVERS[profile.inputMode]

  if (flow === 'app_start') {
    await session.shell(`am force-stop ${LAB_PACKAGE}`)
    await clock.sleep(timings.settleMs)
    const startRes = await session.shell(`am start -W -n ${LAB_ACTIVITY}`)
    await clock.sleep(timings.launchSettleMs)
    slotState.profileConfirmed = false
    const launchMs =
      startRes.exitCode === 0 ? parseLaunchTimeMs(startRes.stdout) : null
    return { app_start_usable: asSampleList(launchMs) }
  }

  if (flow === 'navigation') {
    if (!slotState.profileConfirmed) {
      await runSteps(
        session,
        [driver.confirmProfileStep],
        clock,
        timings.settleMs,
        timings.profileSettleMs,
      )
      slotState.profileConfirmed = true
    }
    await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} reset`)
    await session.shell('logcat -c')
    const { frames, responses, summary } = await runStepsReadingFrames(
      session,
      profile,
      driver.navigationSteps,
      clock,
      timings.settleMs,
    )
    const logRes = await session.shell(
      `logcat -d -v threadtime -s ${driver.timingLogTag}`,
    )
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const logged = driver.logResponses(logs)
    const late = frames.length > 0 ? countFrames(frames) : summary
    return {
      [driver.responseMetric]: logged.length > 0 ? logged : responses,
      late_frames: asSampleList(late.lateFrames),
      late_frame_rate: asSampleList(late.lateFrameRate),
    }
  }

  if (flow === 'play_to_picture') {
    if (!slotState.profileConfirmed) {
      await runSteps(
        session,
        [driver.confirmProfileStep],
        clock,
        timings.settleMs,
        timings.profileSettleMs,
      )
      slotState.profileConfirmed = true
    }
    await session.shell('logcat -c')
    const triggerSteps = driver.playToPictureSteps
    if (triggerSteps.length > 1) {
      await runSteps(
        session,
        triggerSteps.slice(0, -1),
        clock,
        timings.settleMs,
        timings.settleMs,
      )
    }
    // Reading the screen takes seconds, so the mark goes after it.
    const play = await commandOf(
      session,
      triggerSteps.at(-1)!,
      clock,
      timings.settleMs,
    )
    await session.shell('log -t SUITE_MARK play_start')
    await session.shell(play)
    await clock.sleep(timings.playbackWindowMs)
    // A picture later than the window is the loss to catch, not a missing one.
    for (let attempt = 0; attempt < timings.picturePollAttempts; attempt++) {
      const res = await session.shell('logcat -d -v monotonic')
      const seen = parsePlaybackLogs(res.exitCode === 0 ? res.stdout : '')
      if (seen.playToPictureMs !== null) {
        if (attempt > 0) await clock.sleep(timings.playbackWindowMs)
        break
      }
      await clock.sleep(timings.settleMs)
    }
    const [logRes, metricsRes, memRes] = await Promise.all([
      session.shell('logcat -d -v monotonic'),
      session.shell('dumpsys media.metrics'),
      session.shell(`dumpsys meminfo ${LAB_PACKAGE}`),
    ])
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const mediaMetrics = parseMediaMetrics(
      metricsRes.exitCode === 0 ? metricsRes.stdout : '',
      {
        pkg: LAB_PACKAGE,
        triggerMonotonicMs: logs.triggerMonotonicMs,
      },
    )
    slotState.playTriggerMonotonicMs = logs.triggerMonotonicMs
    slotState.playLogsHadStalls = logs.stalls > 0
    slotState.playHadMediaMetrics =
      mediaMetrics.playToPictureMs !== null ||
      mediaMetrics.renderedFrames !== null ||
      mediaMetrics.droppedFrames !== null ||
      mediaMetrics.freezeCount !== null
    const memory = parseMemInfoMiB(memRes.exitCode === 0 ? memRes.stdout : '')
    const playToPictureMs = logs.playToPictureMs ?? mediaMetrics.playToPictureMs
    const playbackObserved =
      playToPictureMs !== null ||
      (mediaMetrics.renderedFrames !== null && mediaMetrics.renderedFrames > 0)
    const stalls =
      logs.stalls > 0
        ? logs.stalls
        : mediaMetrics.freezeCount !== null
          ? mediaMetrics.freezeCount
          : playbackObserved
            ? 0
            : null
    const stallTimeMs =
      logs.stalls > 0
        ? logs.stallTimeMs
        : mediaMetrics.freezeCount !== null
          ? (mediaMetrics.freezeDurationMs ?? 0)
          : playbackObserved
            ? 0
            : null
    const droppedFrames = logs.droppedFrames ?? mediaMetrics.droppedFrames
    return {
      play_to_picture: asSampleList(playToPictureMs),
      stalls: asSampleList(stalls),
      stall_time: asSampleList(stallTimeMs),
      dropped_frames: asSampleList(droppedFrames),
      memory: asSampleList(memory),
    }
  }

  if (flow === 'seek') {
    await session.shell('logcat -c')
    await runSteps(session, driver.seekSteps, clock, timings.settleMs, 0)
    const attempts = Math.max(1, timings.seekPollAttempts)
    for (let attempt = 0; attempt < attempts; attempt++) {
      await clock.sleep(timings.seekPollIntervalMs)
      const logRes = await session.shell('logcat -d -v monotonic')
      const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
      if (logs.seekTimesMs.length > 0) {
        return { seek_time: logs.seekTimesMs }
      }
    }
    return { seek_time: [] }
  }

  if (flow === 'source_switch') {
    await session.shell('logcat -c')
    const steps = driver.sourceSwitchSteps
    await runSteps(
      session,
      steps.slice(0, -1),
      clock,
      timings.settleMs,
      timings.settleMs,
    )
    const pick = await commandOf(
      session,
      steps.at(-1)!,
      clock,
      timings.settleMs,
    )
    if (driver.playBeforePick) {
      await session.shell(driver.playBeforePick)
      await clock.sleep(timings.settleMs)
    }
    await session.shell('log -t SUITE_MARK switch_start')
    await session.shell(pick)
    // `step link, opened` is no substitute for `step file_change`: the new file
    // got ready beside the old one, so its opening takes a few milliseconds.
    const attempts = Math.max(1, timings.switchPollAttempts)
    let lastLog = ''
    for (let attempt = 0; attempt < attempts; attempt++) {
      await clock.sleep(timings.switchPollIntervalMs)
      const logRes = await session.shell('logcat -d -v monotonic')
      lastLog = logRes.exitCode === 0 ? logRes.stdout : ''
      const logs = parsePlaybackLogs(lastLog)
      if (logs.switchTimesMs.length > 0) {
        return { switch_time: logs.switchTimesMs }
      }
    }
    onMissed?.(flow, playerLines(lastLog))
    return { switch_time: [] }
  }

  // `back` flow: return from player/detail and measure response and memory.
  await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} reset`)
  await session.shell('logcat -c')
  const { responses } = await runStepsReadingFrames(
    session,
    profile,
    [driver.backStep],
    clock,
    timings.settleMs,
  )
  slotState.playerClosed = true
  const [logRes, memRes] = await Promise.all([
    session.shell(`logcat -d -v threadtime -s ${driver.timingLogTag}`),
    session.shell(`dumpsys meminfo ${LAB_PACKAGE}`),
  ])
  const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
  const memory = parseMemInfoMiB(memRes.exitCode === 0 ? memRes.stdout : '')
  const logged = driver.logResponses(logs)
  return {
    [driver.responseMetric]: logged.length > 0 ? logged : responses,
    memory: asSampleList(memory),
  }
}

function judgeStrict(
  input: DeviceMeasurementInput,
  options: JudgeDeviceRunOptions,
): DeviceRunResult {
  const result = judgeDeviceRun(input, options)
  const check = validateDeviceResult(result)
  if (!check.ok) {
    throw new Error(
      `Runner produced invalid #5893 result for ${input.flow}/${input.metric}: ${check.issues.join('; ')}`,
    )
  }
  return result
}

/** Close the ports the run opened, also when the keeper owns the session. */
async function removeRelays(
  session: DeviceSession,
): Promise<readonly string[]> {
  if (!session.removeRelays) return []
  try {
    const res = await session.removeRelays()
    return res.exitCode === 0 ? [] : [`removeRelays exited ${res.exitCode}`]
  } catch (error) {
    return [
      `removeRelays: ${error instanceof Error ? error.message : 'failed'}`,
    ]
  }
}

/** Run the complete multi-device suite end-to-end. */
export async function runDeviceSuite(
  options: SuiteRunOptions,
): Promise<SuiteRunReport> {
  const profile = options.profile ?? getDeviceProfile(options.session.device)
  const calibration = options.noiseCalibration ?? profile.noiseCalibration
  const judgeOptions: JudgeDeviceRunOptions = {
    calibration,
    requireTemperature: profile.temperatureSupported,
  }
  const clock = options.clock ?? defaultClock
  const requestedFlows = options.flows?.length
    ? options.flows
    : profile.supportedFlows
  const executedFlows = requestedFlows.filter(
    (flow) => profile.flowMetrics[flow].length > 0,
  )
  const selectedMetrics = listSelectedMetrics(profile, executedFlows)
  const provisionalNoiseFloors = profile.provisionalNoiseFloors.filter(
    ({ flow }) => executedFlows.includes(flow),
  )
  const excludedMetrics = listExcludedMetrics(profile)
  const flowTimings: FlowTimings = {
    settleMs: options.settleMs ?? 800,
    launchSettleMs: options.launchSettleMs ?? 2_500,
    profileSettleMs: options.profileSettleMs ?? 1_500,
    seekPollAttempts: options.seekPollAttempts ?? 5,
    seekPollIntervalMs: options.seekPollIntervalMs ?? 800,
    switchPollAttempts: options.switchPollAttempts ?? 25,
    switchPollIntervalMs: options.switchPollIntervalMs ?? 800,
    playbackWindowMs: options.playbackWindowMs ?? 5_000,
    picturePollAttempts: options.picturePollAttempts ?? 25,
  }
  const { settleMs, launchSettleMs } = flowTimings
  const signInSettleMs = options.signInSettleMs ?? 6_000

  const startedAt = clock.nowMs()
  const limitMs = (options.maxMinutes ?? Infinity) * 60_000
  let longestSlotMs = 0

  const timings = { prepareMs: 0, measureMs: 0, restoreMs: 0 }

  const timePhase = async <T>(
    phase: keyof typeof timings,
    fn: () => Promise<T>,
  ): Promise<T> => {
    const start = clock.nowMs()
    try {
      return await fn()
    } finally {
      timings[phase] += Math.max(0, clock.nowMs() - start)
    }
  }

  // Phase 1: Open configured relays before preflight probes clipUrl (Fire TV
  // over Wi-Fi refuses `adb reverse`, so 127.0.0.1:5181/5182 is only reachable
  // from the device once `devq session relay` is up), then run read-only
  // preflight checks before any device mutation.
  const relayIssues: PreflightIssue[] = []
  if (options.relayPorts?.length && options.session.relay) {
    await timePhase('prepareMs', async () => {
      for (const { devicePort, hostPort } of options.relayPorts!) {
        const relayRes = await options.session.relay!(devicePort, hostPort)
        if (relayRes.exitCode !== 0) {
          relayIssues.push({
            check: 'link_speed',
            message: `failed to relay port ${devicePort} to host ${hostPort} (exit ${relayRes.exitCode})`,
          })
          break
        }
      }
    })
  }

  const rawPreflight = await timePhase('prepareMs', () =>
    runPreflight({
      session: options.session,
      profile,
      baseApkPath: options.baseApkPath,
      candidateApkPath: options.candidateApkPath,
      clipUrl: options.clipUrl,
      minLinkMBps: options.minLinkMBps,
      minStorageMiB: options.minStorageMiB,
      minApiLevel: options.minApiLevel,
      sessionAlreadyOpen: !options.manageSession,
      apkInspector: options.apkInspector,
      mediaProbe: options.mediaProbe,
    }),
  )
  const preflight: PreflightOutcome =
    relayIssues.length === 0
      ? rawPreflight
      : {
          ok: false,
          issues: [...relayIssues, ...rawPreflight.issues],
          facts: rawPreflight.facts,
        }

  const observedModel = preflight.facts.device?.model ?? 'unknown'
  const historyKey = buildHistoryKey(profile.id, observedModel)
  const deviceInfo: DeviceInfo & {
    readonly id: DeviceId
    readonly historyKey: string
  } = {
    id: profile.id,
    model: observedModel,
    os: preflight.facts.device?.os ?? 'unknown',
    historyKey,
  }

  if (!preflight.ok || executedFlows.length === 0) {
    const failedChecks = [...new Set(preflight.issues.map((i) => i.check))]
    const statusReason = !preflight.ok
      ? `preflight_failed_${failedChecks.join('_')}`
      : 'no_supported_flows_selected'
    const results = selectedMetrics.map(({ flow, metric }) =>
      judgeStrict(
        {
          schemaVersion: RESULT_SCHEMA_VERSION,
          device: deviceInfo,
          builds: options.builds,
          flow,
          metric,
          unit: METRIC_UNITS[metric],
          status: 'not_run',
          statusReason,
          pairs: [],
        },
        judgeOptions,
      ),
    )
    const relayErrors = await removeRelays(options.session)
    return {
      schemaVersion: RESULT_SCHEMA_VERSION,
      suiteId: FIXED_SUITE_ID,
      device: {
        ...deviceInfo,
        apiLevel: preflight.facts.device?.apiLevel ?? null,
      },
      builds: options.builds,
      provisionalNoiseFloors,
      noiseCalibration: calibration,
      gating: results.some((r) => r.gating === true),
      preflight,
      schedule: [],
      timings: {
        prepareMs: timings.prepareMs,
        measureMs: 0,
        restoreMs: 0,
        totalMs: timings.prepareMs,
      },
      restoration: {
        executed: false,
        verified: relayErrors.length === 0,
        errors: relayErrors,
      },
      overallVerdict: 'not_run',
      results,
      excludedMetrics,
    }
  }

  const apkByRole = {
    base: {
      path: options.baseApkPath,
      sha256: preflight.facts.baseApkSha256!,
    },
    candidate: {
      path: options.candidateApkPath,
      sha256: preflight.facts.candidateApkSha256!,
    },
  }

  const schedulePlan = planAlternatingSchedule({
    includeControls: options.includeControls,
  })
  const executedSlots: ExecutedSlot[] = []

  // Per-(flow, metric) storage for controls and paired runs.
  const controlRuns = new Map<MetricKey, (BuildRun | null)[]>()
  const pairRuns = new Map<
    MetricKey,
    Map<PairNumber, { base: BuildRun | null; candidate: BuildRun | null }>
  >()
  for (const { flow, metric } of selectedMetrics) {
    const key = metricKey(flow, metric)
    if (options.includeControls) controlRuns.set(key, [null, null, null])
    const map = new Map<
      PairNumber,
      { base: BuildRun | null; candidate: BuildRun | null }
    >()
    for (const pair of [1, 2, 3] as const) {
      map.set(pair, { base: null, candidate: null })
    }
    pairRuns.set(key, map)
  }

  let runStatus: RunStatus = 'completed'
  let statusReason: string | undefined
  let sessionOpened = false
  let samplingActive = false
  let installedSha256: string | null = options.initialInstalledSha256 ?? null
  const restoreErrors: string[] = []
  let restorationExecuted = false

  const missedRuns = (missingReason: string, temperatureC: number | null) =>
    new Map<MetricKey, BuildRun | null>(
      selectedMetrics.map(({ flow, metric }) => [
        metricKey(flow, metric),
        { samples: [null], temperatureC, missingReason },
      ]),
    )

  const recordSlotRuns = (
    slot: ScheduledSlot,
    runsByKey: ReadonlyMap<MetricKey, BuildRun | null>,
  ) => {
    for (const { flow, metric } of selectedMetrics) {
      const key = metricKey(flow, metric)
      const value = runsByKey.get(key) ?? null
      if (slot.scope === 'control') {
        controlRuns.get(key)![slot.pair - 1] = value
      } else {
        const entry = pairRuns.get(key)!.get(slot.pair)!
        if (slot.role === 'base') entry.base = value
        else entry.candidate = value
      }
    }
  }

  try {
    // Phase 2: Session open and isolated Stick wake (in prepareMs; relays were
    // opened before preflight so clipUrl probing can traverse them).
    await timePhase('prepareMs', async () => {
      if (options.manageSession && options.session.open) {
        const openRes = await options.session.open()
        if (openRes.exitCode === DEVQ_EXIT.HUMAN_IN_USE) {
          runStatus = 'interrupted'
          statusReason = 'human_activity_detected'
          return
        }
        if (openRes.exitCode === DEVQ_EXIT.LINK_SLOW) {
          runStatus = 'not_run'
          statusReason = 'session_link_too_slow'
          return
        }
        if (openRes.exitCode !== DEVQ_EXIT.OK) {
          throw new Error(
            `devq session open failed with exit ${openRes.exitCode}`,
          )
        }
        sessionOpened = true
      }

      if (preflight.facts.screenState !== 'on') {
        await options.session.recordDid?.(`keep ${profile.id} awake`, {
          persist: true,
        })
        await options.session.shell('input keyevent KEYCODE_WAKEUP')
        await clock.sleep(settleMs)
      }
    })

    // Phase 3: Alternating build slots.
    if (runStatus === 'completed') {
      for (const slot of schedulePlan) {
        const slotStart = clock.nowMs()
        if (slotStart - startedAt + longestSlotMs > limitMs) {
          runStatus = 'interrupted'
          statusReason = 'time_limit_reached'
          break
        }
        if (options.signal?.aborted) {
          runStatus = 'interrupted'
          statusReason = 'human_activity_detected'
          break
        }

        const inUse = await options.session.checkInUse()
        if (inUse.state === 'human') {
          runStatus = 'interrupted'
          statusReason = 'human_activity_detected'
          break
        }
        if (
          inUse.state === 'unreachable' ||
          (inUse.state === 'busy' && options.manageSession && !sessionOpened)
        ) {
          runStatus = 'interrupted'
          statusReason = `device_${inUse.state}`
          break
        }

        const targetApk = apkByRole[slot.role]
        const needsInstall = installedSha256 !== targetApk.sha256
        let installOk = true
        let cleared = true
        let ready = true

        await timePhase('prepareMs', async () => {
          if (needsInstall) {
            const installRes = await options.session.installApk(targetApk.path)
            if (installRes.exitCode !== 0) {
              installOk = false
              return
            }
            installedSha256 = targetApk.sha256
          }
          await options.session.shell(`am force-stop ${LAB_PACKAGE}`)
          // The app keeps the source it played last, so a slot that inherits
          // the switch of the one before starts from another row (#5895).
          const clearRes = await options.session.clearAppData(LAB_PACKAGE)
          if (clearRes.exitCode !== 0) {
            cleared = false
            return
          }
          await options.resetFixture?.()
          // The first opening signs in to the lab Casa. No flow measures it.
          await options.session.shell(`am start -W -n ${LAB_ACTIVITY}`)
          await clock.sleep(signInSettleMs)
          await options.session.shell(`am force-stop ${LAB_PACKAGE}`)
          ready = await settled(options.session, clock)
          await options.session.shell('logcat -c')
          // When app_start is not the measured first flow (e.g. TCL player-only
          // mode), bring the lab app to foreground in prep without scoring it.
          if (executedFlows.length > 0 && executedFlows[0] !== 'app_start') {
            await options.session.shell(`am start -W -n ${LAB_ACTIVITY}`)
            await clock.sleep(launchSettleMs)
          }
        })

        if (!installOk || !cleared) {
          executedSlots.push({
            ...slot,
            installed: installOk && needsInstall,
            skippedInstall: !needsInstall,
            status: 'failed',
          })
          runStatus = 'interrupted'
          statusReason = installOk ? 'clear_app_data_failed' : 'install_failed'
          break
        }

        // Measure phase for this slot.
        let slotOutcome: ExecutedSlot['status'] = 'measured'
        let stopSuite = false

        await timePhase('measureMs', async () => {
          if (!ready) {
            slotOutcome = 'spoiled'
            recordSlotRuns(slot, missedRuns('device_not_settled', null))
            return
          }
          const begin = await options.session.begin()
          if (!begin.ok) {
            if (begin.cause === 'human') {
              slotOutcome = 'interrupted'
              runStatus = 'interrupted'
              statusReason = 'human_activity_detected'
              stopSuite = true
              return
            }
            slotOutcome = 'spoiled'
            recordSlotRuns(slot, missedRuns('run_spoiled', null))
            await options.session.end()
            return
          }

          if (profile.allowScreenCapture && options.session.startSample) {
            const sampleStart = await options.session.startSample(LAB_PACKAGE)
            if (sampleStart.exitCode === 0) samplingActive = true
          }

          const collected = new Map<MetricKey, readonly number[]>()
          const slotState: SlotState = {
            profileConfirmed: false,
            playTriggerMonotonicMs: null,
            playLogsHadStalls: false,
            playHadMediaMetrics: false,
            playerClosed: false,
          }
          let flowInterrupted = false
          let screenLost = false

          try {
            for (const flow of executedFlows) {
              if (options.signal?.aborted) {
                flowInterrupted = true
                runStatus = 'interrupted'
                statusReason = 'human_activity_detected'
                break
              }
              let metrics: Awaited<ReturnType<typeof runFlowOnDevice>>
              try {
                metrics = await runFlowOnDevice(
                  options.session,
                  profile,
                  flow,
                  clock,
                  flowTimings,
                  slotState,
                  options.onMissed,
                )
              } catch (error) {
                if (!(error instanceof TargetMissing)) throw error
                options.onMissed?.(flow, [error.message])
                screenLost = true
                // What follows would touch, and measure, another page.
                break
              }
              for (const metric of profile.flowMetrics[flow]) {
                collected.set(metricKey(flow, metric), metrics[metric] ?? [])
              }
            }

            // Android flushes `media.metrics` codec records when the player
            // closes; if mid-playback metrics were empty, close the player
            // cleanly and backfill playback stats before `force-stop`.
            if (
              !flowInterrupted &&
              !screenLost &&
              executedFlows.includes('play_to_picture') &&
              !slotState.playHadMediaMetrics
            ) {
              if (!slotState.playerClosed) {
                const driver = INPUT_DRIVERS[profile.inputMode]
                await options.session.shell(driver.backStep)
                await clock.sleep(settleMs)
                slotState.playerClosed = true
              }
              const postMetricsRes = await options.session.shell(
                'dumpsys media.metrics',
              )
              const postMetrics = parseMediaMetrics(
                postMetricsRes.exitCode === 0 ? postMetricsRes.stdout : '',
                {
                  pkg: LAB_PACKAGE,
                  triggerMonotonicMs: slotState.playTriggerMonotonicMs,
                },
              )
              const playMetrics = new Set(profile.flowMetrics.play_to_picture)
              const playKey = metricKey('play_to_picture', 'play_to_picture')
              if (
                playMetrics.has('play_to_picture') &&
                (collected.get(playKey)?.length ?? 0) === 0 &&
                postMetrics.playToPictureMs !== null
              ) {
                collected.set(playKey, [postMetrics.playToPictureMs])
              }
              const droppedKey = metricKey('play_to_picture', 'dropped_frames')
              if (
                playMetrics.has('dropped_frames') &&
                (collected.get(droppedKey)?.length ?? 0) === 0 &&
                postMetrics.droppedFrames !== null
              ) {
                collected.set(droppedKey, [postMetrics.droppedFrames])
              }
              const postObserved =
                postMetrics.playToPictureMs !== null ||
                (postMetrics.renderedFrames !== null &&
                  postMetrics.renderedFrames > 0)
              if (!slotState.playLogsHadStalls) {
                const stallsKey = metricKey('play_to_picture', 'stalls')
                if (playMetrics.has('stalls')) {
                  if (postMetrics.freezeCount !== null) {
                    collected.set(stallsKey, [postMetrics.freezeCount])
                  } else if (
                    (collected.get(stallsKey)?.length ?? 0) === 0 &&
                    postObserved
                  ) {
                    collected.set(stallsKey, [0])
                  }
                }
                const stallTimeKey = metricKey('play_to_picture', 'stall_time')
                if (playMetrics.has('stall_time')) {
                  if (postMetrics.freezeCount !== null) {
                    collected.set(stallTimeKey, [
                      postMetrics.freezeDurationMs ?? 0,
                    ])
                  } else if (
                    (collected.get(stallTimeKey)?.length ?? 0) === 0 &&
                    postObserved
                  ) {
                    collected.set(stallTimeKey, [0])
                  }
                }
              }
            }
          } finally {
            if (samplingActive && options.session.stopSample) {
              try {
                await options.session.stopSample()
              } catch (error) {
                restoreErrors.push(
                  `stopSample: ${error instanceof Error ? error.message : 'failed'}`,
                )
              } finally {
                samplingActive = false
              }
            }
          }

          const tempC = flowInterrupted
            ? null
            : await readTemperatureC(options.session)
          const end = await options.session.end()

          if (flowInterrupted || (!end.ok && end.cause === 'human')) {
            slotOutcome = 'interrupted'
            runStatus = 'interrupted'
            statusReason = 'human_activity_detected'
            stopSuite = true
            return
          }

          if (!end.ok && end.cause === 'spoiled') {
            slotOutcome = 'spoiled'
            recordSlotRuns(slot, missedRuns('run_spoiled', tempC))
            return
          }

          const slotRuns = new Map<MetricKey, BuildRun | null>()
          for (const { flow, metric } of selectedMetrics) {
            const key = metricKey(flow, metric)
            const rawSamples = collected.get(key)
            const hasSamples = rawSamples !== undefined && rawSamples.length > 0
            slotRuns.set(key, {
              samples: hasSamples ? [...rawSamples] : [null],
              temperatureC: tempC,
              ...(hasSamples
                ? {}
                : {
                    missingReason:
                      screenLost && rawSamples === undefined
                        ? 'screen_not_found'
                        : 'metric_not_observed',
                  }),
            })
          }
          recordSlotRuns(slot, slotRuns)
        })

        executedSlots.push({
          ...slot,
          installed: needsInstall,
          skippedInstall: !needsInstall,
          status: slotOutcome,
        })

        longestSlotMs = Math.max(longestSlotMs, clock.nowMs() - slotStart)
        if (stopSuite) break
      }
    }
  } catch (error) {
    runStatus = 'interrupted'
    statusReason = statusReason ?? sanitizeErrorReason(error)
  } finally {
    // Phase 4: Guaranteed device restoration in `finally`.
    restorationExecuted = true
    await timePhase('restoreMs', async () => {
      if (samplingActive && options.session.stopSample) {
        try {
          await options.session.stopSample()
        } catch (error) {
          restoreErrors.push(
            `stopSample: ${error instanceof Error ? error.message : 'failed'}`,
          )
        } finally {
          samplingActive = false
        }
      }

      try {
        const stopRes = await options.session.shell(
          `am force-stop ${LAB_PACKAGE}`,
        )
        if (stopRes.exitCode !== 0) {
          restoreErrors.push(`force-stop exited ${stopRes.exitCode}`)
        }
      } catch (error) {
        restoreErrors.push(
          `force-stop: ${error instanceof Error ? error.message : 'failed'}`,
        )
      }

      try {
        const clearRes = await options.session.clearAppData(LAB_PACKAGE)
        if (clearRes.exitCode !== 0) {
          restoreErrors.push(`clearAppData exited ${clearRes.exitCode}`)
        }
      } catch (error) {
        restoreErrors.push(
          `clearAppData: ${error instanceof Error ? error.message : 'failed'}`,
        )
      }

      restoreErrors.push(...(await removeRelays(options.session)))

      if (options.manageSession && sessionOpened && options.session.close) {
        try {
          const closeRes = await options.session.close()
          if (closeRes.exitCode !== 0) {
            restoreErrors.push(`session close exited ${closeRes.exitCode}`)
          }
        } catch (error) {
          restoreErrors.push(
            `session close: ${error instanceof Error ? error.message : 'failed'}`,
          )
        }
      }
    })
  }

  // Phase 5: Judge and validate every `#5893` result.
  const results = selectedMetrics.map(({ flow, metric }) => {
    const key = metricKey(flow, metric)
    const pairs: MeasurementPair[] =
      runStatus === 'not_run'
        ? []
        : PLANNED_PAIR_ORDERS.map((order, idx) => {
            const pair = (idx + 1) as PairNumber
            const recorded = pairRuns.get(key)!.get(pair)!
            return {
              pair,
              order,
              base: recorded.base,
              candidate: recorded.candidate,
            }
          })

    return judgeStrict(
      {
        schemaVersion: RESULT_SCHEMA_VERSION,
        device: deviceInfo,
        builds: options.builds,
        flow,
        metric,
        unit: METRIC_UNITS[metric],
        status: runStatus,
        ...(statusReason ? { statusReason } : {}),
        ...(options.includeControls && runStatus !== 'not_run'
          ? { controls: controlRuns.get(key)! }
          : {}),
        pairs,
      },
      judgeOptions,
    )
  })

  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    suiteId: FIXED_SUITE_ID,
    device: {
      ...deviceInfo,
      apiLevel: preflight.facts.device?.apiLevel ?? null,
    },
    builds: options.builds,
    provisionalNoiseFloors,
    noiseCalibration: calibration,
    gating: results.some((r) => r.gating === true),
    preflight,
    schedule: executedSlots,
    timings: {
      prepareMs: timings.prepareMs,
      measureMs: timings.measureMs,
      restoreMs: timings.restoreMs,
      totalMs: timings.prepareMs + timings.measureMs + timings.restoreMs,
    },
    restoration: {
      executed: restorationExecuted,
      verified: restoreErrors.length === 0,
      errors: restoreErrors,
    },
    overallVerdict: aggregateVerdict(results),
    results,
    excludedMetrics,
  }
}
