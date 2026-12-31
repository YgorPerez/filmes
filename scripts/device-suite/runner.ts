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
  parseGfxInfo,
  parseLaunchTimeMs,
  parseMemInfoMiB,
  parsePlaybackLogs,
  parseTemperatureC,
} from './parsers.ts'
import {
  runPreflight,
  type ApkInspector,
  type MediaProbe,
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
import { judgeDeviceRun, type JudgeDeviceRunOptions } from './verdict.ts'

export type Clock = {
  nowMs(): number
  sleep(ms: number): Promise<void>
}

export const defaultClock: Clock = {
  nowMs: () => Date.now(),
  sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Canonical metrics collected by each Fire Stick flow (#5891). */
export const FLOW_METRICS: Readonly<
  Record<DeviceFlow, readonly DeviceMetric[]>
> = {
  app_start: ['app_start_usable'],
  navigation: ['key_response', 'late_frames', 'late_frame_rate'],
  play_to_picture: [
    'play_to_picture',
    'stalls',
    'stall_time',
    'dropped_frames',
    'memory',
  ],
  seek: ['seek_time'],
  source_switch: ['switch_time'],
  back: ['key_response', 'memory'],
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
  readonly mediaProbe: MediaProbe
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
  readonly playbackWindowMs?: number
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

/** Redmi Note 11 Pro (1080 x 2400 upright, 2400 x 1080 landscape player)
 * touch targets from `packages/finder/phone-latency.ts` and `phone-routes.ts`. */
const REDMI_TOUCH = {
  tabs: {
    today: { x: 108, y: 2250 },
    explore: { x: 324, y: 2250 },
    sessions: { x: 540, y: 2250 },
  },
  firstCard: { x: 270, y: 1100 },
  playStart: { x: 540, y: 1606 },
  playerPicture: { x: 1200, y: 230 },
  playerSeekAhead: { x: 1497, y: 540 },
  playerSources: { x: 1860, y: 940 },
  playerAltSource: { x: 1200, y: 540 },
} as const

async function runTouchFlowOnDevice(
  session: DeviceSession,
  profile: DeviceProfile,
  flow: DeviceFlow,
  clock: Clock,
  settleMs: number,
  playbackWindowMs: number,
): Promise<Partial<Record<DeviceMetric, number | null>>> {
  if (flow === 'app_start') {
    await session.shell(`am force-stop ${LAB_PACKAGE}`)
    await clock.sleep(settleMs)
    const startRes = await session.shell(`am start -W -n ${LAB_ACTIVITY}`)
    await clock.sleep(settleMs)
    const launchMs =
      startRes.exitCode === 0 ? parseLaunchTimeMs(startRes.stdout) : null
    return { app_start_usable: launchMs }
  }

  if (flow === 'navigation') {
    await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} reset`)
    await session.shell('logcat -c')
    for (const tab of [
      REDMI_TOUCH.tabs.explore,
      REDMI_TOUCH.tabs.sessions,
      REDMI_TOUCH.tabs.today,
    ]) {
      await session.shell(`input tap ${tab.x} ${tab.y}`)
      await clock.sleep(settleMs)
    }
    await session.shell('input swipe 540 1700 540 800 100')
    await clock.sleep(settleMs)
    await session.shell('input swipe 540 800 540 1700 100')
    await clock.sleep(settleMs)
    const [gfxRes, logRes] = await Promise.all([
      session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} framestats`),
      session.shell('logcat -d -v threadtime -s TouchTiming:I'),
    ])
    const gfx = parseGfxInfo(gfxRes.exitCode === 0 ? gfxRes.stdout : '', {
      refreshRateHz: profile.refreshRateHz,
    })
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const touchResponse =
      logs.touchResponsesMs.length > 0
        ? logs.touchResponsesMs[Math.floor(logs.touchResponsesMs.length / 2)]!
        : gfx.touchResponseMs
    return {
      touch_response: touchResponse,
      late_frames: gfx.lateFrames,
      late_frame_rate: gfx.lateFrameRate,
    }
  }

  if (flow === 'play_to_picture') {
    await session.shell('logcat -c')
    await session.shell(
      `input tap ${REDMI_TOUCH.firstCard.x} ${REDMI_TOUCH.firstCard.y}`,
    )
    await clock.sleep(settleMs)
    await session.shell(
      `input tap ${REDMI_TOUCH.playStart.x} ${REDMI_TOUCH.playStart.y}`,
    )
    await clock.sleep(playbackWindowMs)
    const [logRes, memRes] = await Promise.all([
      session.shell('logcat -d -v threadtime'),
      session.shell(`dumpsys meminfo ${LAB_PACKAGE}`),
    ])
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const memory = parseMemInfoMiB(memRes.exitCode === 0 ? memRes.stdout : '')
    return {
      play_to_picture: logs.playToPictureMs,
      stalls: logs.playToPictureMs !== null ? logs.stalls : null,
      stall_time: logs.playToPictureMs !== null ? logs.stallTimeMs : null,
      dropped_frames: logs.droppedFrames,
      memory,
    }
  }

  if (flow === 'seek') {
    await session.shell('logcat -c')
    await session.shell(
      `input tap ${REDMI_TOUCH.playerPicture.x} ${REDMI_TOUCH.playerPicture.y}`,
    )
    await clock.sleep(settleMs)
    await session.shell(
      `input tap ${REDMI_TOUCH.playerSeekAhead.x} ${REDMI_TOUCH.playerSeekAhead.y}`,
    )
    await clock.sleep(settleMs)
    const logRes = await session.shell('logcat -d -v threadtime')
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const seekMs =
      logs.seekTimesMs.length > 0
        ? logs.seekTimesMs[logs.seekTimesMs.length - 1]!
        : null
    return { seek_time: seekMs }
  }

  if (flow === 'source_switch') {
    await session.shell('logcat -c')
    await session.shell(
      `input tap ${REDMI_TOUCH.playerPicture.x} ${REDMI_TOUCH.playerPicture.y}`,
    )
    await clock.sleep(settleMs)
    await session.shell(
      `input tap ${REDMI_TOUCH.playerSources.x} ${REDMI_TOUCH.playerSources.y}`,
    )
    await clock.sleep(settleMs)
    await session.shell(
      `input tap ${REDMI_TOUCH.playerAltSource.x} ${REDMI_TOUCH.playerAltSource.y}`,
    )
    await clock.sleep(playbackWindowMs)
    const logRes = await session.shell('logcat -d -v threadtime')
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const switchMs =
      logs.switchTimesMs.length > 0
        ? logs.switchTimesMs[logs.switchTimesMs.length - 1]!
        : null
    return { switch_time: switchMs }
  }

  // `back` flow by touch edge gesture, measuring touch response and memory.
  await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} reset`)
  await session.shell('logcat -c')
  await session.shell('input swipe 20 1200 320 1200 120')
  await clock.sleep(settleMs)
  const [gfxRes, logRes, memRes] = await Promise.all([
    session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} framestats`),
    session.shell('logcat -d -v threadtime -s TouchTiming:I'),
    session.shell(`dumpsys meminfo ${LAB_PACKAGE}`),
  ])
  const gfx = parseGfxInfo(gfxRes.exitCode === 0 ? gfxRes.stdout : '', {
    refreshRateHz: profile.refreshRateHz,
  })
  const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
  const memory = parseMemInfoMiB(memRes.exitCode === 0 ? memRes.stdout : '')
  const touchResponse =
    logs.touchResponsesMs.length > 0
      ? logs.touchResponsesMs[0]!
      : gfx.touchResponseMs
  return {
    touch_response: touchResponse,
    memory,
  }
}

async function runFlowOnDevice(
  session: DeviceSession,
  profile: DeviceProfile,
  flow: DeviceFlow,
  clock: Clock,
  settleMs: number,
  playbackWindowMs: number,
): Promise<Partial<Record<DeviceMetric, number | null>>> {
  if (profile.inputMode === 'touch') {
    return runTouchFlowOnDevice(
      session,
      profile,
      flow,
      clock,
      settleMs,
      playbackWindowMs,
    )
  }

  if (flow === 'app_start') {
    await session.shell(`am force-stop ${LAB_PACKAGE}`)
    await clock.sleep(settleMs)
    const startRes = await session.shell(`am start -W -n ${LAB_ACTIVITY}`)
    await clock.sleep(settleMs)
    const launchMs =
      startRes.exitCode === 0 ? parseLaunchTimeMs(startRes.stdout) : null
    return { app_start_usable: launchMs }
  }

  if (flow === 'navigation') {
    await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} reset`)
    await session.shell('logcat -c')
    for (const keyCode of [22, 22, 21, 20, 19]) {
      await session.shell(`input keyevent ${keyCode}`)
      await clock.sleep(settleMs)
    }
    const [gfxRes, logRes] = await Promise.all([
      session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} framestats`),
      session.shell('logcat -d -v threadtime -s RingTiming:I'),
    ])
    const gfx = parseGfxInfo(gfxRes.exitCode === 0 ? gfxRes.stdout : '', {
      refreshRateHz: profile.refreshRateHz,
    })
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const keyResponse =
      logs.keyResponsesMs.length > 0
        ? logs.keyResponsesMs[Math.floor(logs.keyResponsesMs.length / 2)]!
        : gfx.keyResponseMs
    return {
      key_response: keyResponse,
      late_frames: gfx.lateFrames,
      late_frame_rate: gfx.lateFrameRate,
    }
  }

  if (flow === 'play_to_picture') {
    await session.shell('logcat -c')
    // Open first card and press Play (DPAD_CENTER = 23).
    await session.shell('input keyevent 23')
    await clock.sleep(settleMs)
    await session.shell('input keyevent 23')
    await clock.sleep(playbackWindowMs)
    const [logRes, memRes] = await Promise.all([
      session.shell('logcat -d -v threadtime'),
      session.shell(`dumpsys meminfo ${LAB_PACKAGE}`),
    ])
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const memory = parseMemInfoMiB(memRes.exitCode === 0 ? memRes.stdout : '')
    return {
      play_to_picture: logs.playToPictureMs,
      stalls: logs.playToPictureMs !== null ? logs.stalls : null,
      stall_time: logs.playToPictureMs !== null ? logs.stallTimeMs : null,
      dropped_frames: logs.droppedFrames,
      memory,
    }
  }

  if (flow === 'seek') {
    await session.shell('logcat -c')
    await session.shell('input keyevent 22')
    await clock.sleep(settleMs)
    await session.shell('input keyevent 23')
    await clock.sleep(settleMs)
    const logRes = await session.shell('logcat -d -v threadtime')
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const seekMs =
      logs.seekTimesMs.length > 0
        ? logs.seekTimesMs[logs.seekTimesMs.length - 1]!
        : null
    return { seek_time: seekMs }
  }

  if (flow === 'source_switch') {
    await session.shell('logcat -c')
    // Open player controls, navigate to sources, and pick alternate source.
    await session.shell('input keyevent 20')
    await clock.sleep(settleMs)
    await session.shell('input keyevent 23')
    await clock.sleep(settleMs)
    await session.shell('input keyevent 20')
    await clock.sleep(settleMs)
    await session.shell('input keyevent 23')
    await clock.sleep(playbackWindowMs)
    const logRes = await session.shell('logcat -d -v threadtime')
    const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
    const switchMs =
      logs.switchTimesMs.length > 0
        ? logs.switchTimesMs[logs.switchTimesMs.length - 1]!
        : null
    return { switch_time: switchMs }
  }

  // `back` flow: press BACK (4), measure response and post-return memory.
  await session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} reset`)
  await session.shell('logcat -c')
  await session.shell('input keyevent 4')
  await clock.sleep(settleMs)
  const [gfxRes, logRes, memRes] = await Promise.all([
    session.shell(`dumpsys gfxinfo ${LAB_PACKAGE} framestats`),
    session.shell('logcat -d -v threadtime -s RingTiming:I'),
    session.shell(`dumpsys meminfo ${LAB_PACKAGE}`),
  ])
  const gfx = parseGfxInfo(gfxRes.exitCode === 0 ? gfxRes.stdout : '', {
    refreshRateHz: profile.refreshRateHz,
  })
  const logs = parsePlaybackLogs(logRes.exitCode === 0 ? logRes.stdout : '')
  const memory = parseMemInfoMiB(memRes.exitCode === 0 ? memRes.stdout : '')
  const keyResponse =
    logs.keyResponsesMs.length > 0 ? logs.keyResponsesMs[0]! : gfx.keyResponseMs
  return {
    key_response: keyResponse,
    memory,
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

/** Run the complete multi-device suite end-to-end. */
export async function runDeviceSuite(
  options: SuiteRunOptions,
): Promise<SuiteRunReport> {
  const profile = options.profile ?? getDeviceProfile(options.session.device)
  const calibration = options.noiseCalibration ?? profile.noiseCalibration
  const clock = options.clock ?? defaultClock
  const requestedFlows = options.flows?.length
    ? options.flows
    : profile.supportedFlows
  const executedFlows = requestedFlows.filter(
    (flow) => profile.flowMetrics[flow].length > 0,
  )
  const selectedMetrics = listSelectedMetrics(profile, executedFlows)
  const excludedMetrics = listExcludedMetrics(profile)
  const settleMs = options.settleMs ?? 800
  const playbackWindowMs = options.playbackWindowMs ?? 5_000

  const startedAt = clock.nowMs()
  const limitMs = (options.maxMinutes ?? Infinity) * 60_000
  let longestSlotMs = 0

  let prepareMs = 0
  let measureMs = 0
  let restoreMs = 0

  const timePrepare = async <T>(fn: () => Promise<T>): Promise<T> => {
    const start = clock.nowMs()
    try {
      return await fn()
    } finally {
      prepareMs += Math.max(0, clock.nowMs() - start)
    }
  }

  const timeMeasure = async <T>(fn: () => Promise<T>): Promise<T> => {
    const start = clock.nowMs()
    try {
      return await fn()
    } finally {
      measureMs += Math.max(0, clock.nowMs() - start)
    }
  }

  const timeRestore = async <T>(fn: () => Promise<T>): Promise<T> => {
    const start = clock.nowMs()
    try {
      return await fn()
    } finally {
      restoreMs += Math.max(0, clock.nowMs() - start)
    }
  }

  // Phase 1: Read-only preflight before any device mutation.
  const preflight = await timePrepare(() =>
    runPreflight({
      session: options.session,
      profile,
      baseApkPath: options.baseApkPath,
      candidateApkPath: options.candidateApkPath,
      clipUrl: options.clipUrl,
      minLinkMBps: options.minLinkMBps,
      minStorageMiB: options.minStorageMiB,
      minApiLevel: options.minApiLevel,
      apkInspector: options.apkInspector,
      mediaProbe: options.mediaProbe,
    }),
  )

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
        { calibration },
      ),
    )
    return {
      schemaVersion: RESULT_SCHEMA_VERSION,
      suiteId: FIXED_SUITE_ID,
      device: {
        ...deviceInfo,
        apiLevel: preflight.facts.device?.apiLevel ?? null,
      },
      builds: options.builds,
      noiseCalibration: calibration,
      gating: results.some((r) => r.gating === true),
      preflight,
      schedule: [],
      timings: {
        prepareMs,
        measureMs: 0,
        restoreMs: 0,
        totalMs: prepareMs,
      },
      restoration: { executed: false, verified: true, errors: [] },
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
    // Phase 2: Session open, relays, and isolated Stick wake (in prepareMs).
    await timePrepare(async () => {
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

      if (options.relayPorts && options.session.relay) {
        for (const { devicePort, hostPort } of options.relayPorts) {
          const relayRes = await options.session.relay(devicePort, hostPort)
          if (relayRes.exitCode !== 0) {
            throw new Error(`failed to relay port ${devicePort}`)
          }
        }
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
        if (inUse.state !== 'free') {
          runStatus = 'interrupted'
          statusReason = `device_${inUse.state}`
          break
        }

        const targetApk = apkByRole[slot.role]
        const needsInstall = installedSha256 !== targetApk.sha256
        let installOk = true

        await timePrepare(async () => {
          if (needsInstall) {
            const installRes = await options.session.installApk(targetApk.path)
            if (installRes.exitCode !== 0) {
              installOk = false
              return
            }
            installedSha256 = targetApk.sha256
          }
          await options.session.shell(`am force-stop ${LAB_PACKAGE}`)
          await options.session.shell('logcat -c')
          // When app_start is not the measured first flow (e.g. TCL player-only
          // mode), bring the lab app to foreground in prep without scoring it.
          if (executedFlows.length > 0 && executedFlows[0] !== 'app_start') {
            await options.session.shell(`am start -W -n ${LAB_ACTIVITY}`)
            await clock.sleep(settleMs)
          }
        })

        if (!installOk) {
          executedSlots.push({
            ...slot,
            installed: false,
            skippedInstall: !needsInstall,
            status: 'failed',
          })
          runStatus = 'interrupted'
          statusReason = 'install_failed'
          break
        }

        // Measure phase for this slot.
        let slotOutcome: ExecutedSlot['status'] = 'measured'
        let stopSuite = false

        await timeMeasure(async () => {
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
            const spoiledMap = new Map<MetricKey, BuildRun | null>()
            for (const { flow, metric } of selectedMetrics) {
              spoiledMap.set(metricKey(flow, metric), {
                samples: [null],
                temperatureC: null,
                missingReason: 'run_spoiled',
              })
            }
            recordSlotRuns(slot, spoiledMap)
            await options.session.end()
            return
          }

          if (profile.allowScreenCapture && options.session.startSample) {
            const sampleStart = await options.session.startSample(LAB_PACKAGE)
            if (sampleStart.exitCode === 0) samplingActive = true
          }

          const collected = new Map<MetricKey, number | null>()
          let flowInterrupted = false

          try {
            for (const flow of executedFlows) {
              if (options.signal?.aborted) {
                flowInterrupted = true
                runStatus = 'interrupted'
                statusReason = 'human_activity_detected'
                break
              }
              const metrics = await runFlowOnDevice(
                options.session,
                profile,
                flow,
                clock,
                settleMs,
                playbackWindowMs,
              )
              for (const metric of profile.flowMetrics[flow]) {
                collected.set(metricKey(flow, metric), metrics[metric] ?? null)
              }
            }
          } finally {
            if (samplingActive && options.session.stopSample) {
              await options.session.stopSample().catch(() => null)
              samplingActive = false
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
            const spoiledMap = new Map<MetricKey, BuildRun | null>()
            for (const { flow, metric } of selectedMetrics) {
              spoiledMap.set(metricKey(flow, metric), {
                samples: [null],
                temperatureC: tempC,
                missingReason: 'run_spoiled',
              })
            }
            recordSlotRuns(slot, spoiledMap)
            return
          }

          const slotRuns = new Map<MetricKey, BuildRun | null>()
          for (const { flow, metric } of selectedMetrics) {
            const key = metricKey(flow, metric)
            const sample = collected.get(key) ?? null
            slotRuns.set(key, {
              samples: [sample],
              temperatureC: tempC,
              ...(sample === null
                ? { missingReason: 'metric_not_observed' }
                : {}),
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
  } catch {
    runStatus = 'interrupted'
    statusReason = statusReason ?? 'unexpected_device_error'
  } finally {
    // Phase 4: Guaranteed device restoration in `finally`.
    restorationExecuted = true
    await timeRestore(async () => {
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
      { calibration },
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
    noiseCalibration: calibration,
    gating: results.some((r) => r.gating === true),
    preflight,
    schedule: executedSlots,
    timings: {
      prepareMs,
      measureMs,
      restoreMs,
      totalMs: prepareMs + measureMs + restoreMs,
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
