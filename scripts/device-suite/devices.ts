// Explicit device profiles, separate model/history identities, noise
// calibration config, and the device parity matrix for the fixed suite (#5896).
// Plain `node` runs files that import this, so only erasable TypeScript syntax
// is used.

import {
  DEVICE_IDS,
  FLOWS,
  METRIC_UNITS,
  deviceReportsTemperature,
  type DeviceFlow,
  type DeviceId,
  type DeviceInfo,
  type DeviceMetric,
  type MetricUnit,
} from './schema.ts'

export { DEVICE_IDS, type DeviceId }

export type DeviceFormFactor = 'tv' | 'phone'
export type DeviceInputMode = 'key' | 'touch'
export type NoiseCalibrationStatus = 'calibrated' | 'uncalibrated'

export type DeviceNoiseCalibration = {
  readonly status: NoiseCalibrationStatus
  /** Required for calibrated floors, checked against the session and Android properties. */
  readonly deviceId?: DeviceId
  readonly model?: string
  /** Measured per-metric noise floors from same-build calibration runs (#5895, #5896). */
  readonly floors: Readonly<Partial<Record<DeviceMetric, number>>>
  readonly calibratedAt?: string
  readonly note: string
}

// Pilot #5895, pending independent validation. Report only, outside calibration.
type ProvisionalNoiseFloor = {
  readonly flow: DeviceFlow
  readonly metric: DeviceMetric
  readonly floorMs: number
  readonly exploratory?: true
  readonly sameBuildMaxMs?: number
}

export type DeviceProfile = {
  readonly id: DeviceId
  readonly label: string
  readonly clientColumn: string
  /** Base history namespace; combined with hardware model so firestick and
   * firestick2 never merge even if a model string is shared. */
  readonly historyKey: DeviceId
  readonly formFactor: DeviceFormFactor
  readonly inputMode: DeviceInputMode
  readonly responseMetric: 'key_response' | 'touch_response' | null
  readonly playerOnly: boolean
  readonly allowScreenCapture: boolean
  readonly requiresHdmiCecIsolation: boolean
  /** Whether a sensor can be read over adb; without one, runs are judged with
   * no temperature instead of staying inconclusive (#5895). */
  readonly temperatureSupported: boolean
  readonly minApiLevel: number
  readonly refreshRateHz: number
  readonly supportedFlows: readonly DeviceFlow[]
  readonly flowMetrics: Readonly<Record<DeviceFlow, readonly DeviceMetric[]>>
  readonly unsupportedMetrics: Readonly<Partial<Record<DeviceMetric, string>>>
  readonly provisionalNoiseFloors: readonly ProvisionalNoiseFloor[]
  readonly noiseCalibration: DeviceNoiseCalibration
}

export type ParityCell =
  | {
      readonly supported: true
      readonly mode: 'key' | 'touch' | 'player' | 'system'
      readonly note: string
    }
  | {
      readonly supported: false
      readonly mode: 'unsupported'
      readonly reason: string
    }

export type DeviceParityRow = {
  readonly metric: DeviceMetric
  readonly unit: MetricUnit
  readonly flows: readonly DeviceFlow[]
  readonly devices: Readonly<Record<DeviceId, ParityCell>>
}

const UNCALIBRATED_NOTE =
  'Provisional floors are informational only. Independent calibration is pending (#5895, #5896).'

const UNCALIBRATED_DEFAULT: DeviceNoiseCalibration = {
  status: 'uncalibrated',
  floors: {},
  note: UNCALIBRATED_NOTE,
}

const FIRE_TV_FLOW_METRICS: Readonly<
  Record<DeviceFlow, readonly DeviceMetric[]>
> = {
  app_start: ['app_start_usable'],
  navigation: ['key_response', 'late_frames', 'late_frame_rate'],
  play_to_picture: [
    'watch_to_frame',
    'watch_to_ready',
    'watch_to_motion',
    'stalls',
    'stall_time',
    'dropped_frames',
    'memory',
  ],
  seek: ['seek_time'],
  source_switch: ['switch_time'],
  back: ['key_response', 'memory'],
}

const REDMI_FLOW_METRICS: Readonly<
  Record<DeviceFlow, readonly DeviceMetric[]>
> = {
  app_start: ['app_start_usable'],
  navigation: ['touch_response', 'late_frames', 'late_frame_rate'],
  play_to_picture: [
    'watch_to_frame',
    'watch_to_ready',
    'watch_to_motion',
    'stalls',
    'stall_time',
    'dropped_frames',
    'memory',
  ],
  seek: ['seek_time'],
  source_switch: ['switch_time'],
  back: ['touch_response', 'memory'],
}

const TCL_FLOW_METRICS: Readonly<Record<DeviceFlow, readonly DeviceMetric[]>> =
  {
    app_start: [],
    navigation: [],
    play_to_picture: [
      'watch_to_frame',
      'watch_to_ready',
      'watch_to_motion',
      'stalls',
      'stall_time',
      'memory',
    ],
    seek: ['seek_time'],
    source_switch: ['switch_time'],
    back: [],
  }

const FIRE_TV_UNSUPPORTED: Readonly<Partial<Record<DeviceMetric, string>>> = {
  touch_response:
    'Fire TV Stick has no touchscreen and is driven by D-pad remote keys; key_response measures input latency instead.',
}

const REDMI_UNSUPPORTED: Readonly<Partial<Record<DeviceMetric, string>>> = {
  key_response:
    'Redmi is a phone driven by touch taps, swipes and edge gestures rather than a TV remote; touch_response measures input latency instead.',
}

const TCL_UNSUPPORTED: Readonly<Partial<Record<DeviceMetric, string>>> = {
  app_start_usable:
    'TCL runs in player-only mode without screen capture (#5891), so UI launch-to-usable readiness is excluded.',
  key_response:
    'TCL runs in player-only mode without screen capture or UI input-to-frame instrumentation.',
  touch_response:
    'TCL is a TV driven by remote control (no touchscreen) and runs in player-only mode without screen capture.',
  late_frames:
    'TCL runs in player-only mode without screen capture or gfxinfo UI frame capture.',
  late_frame_rate:
    'TCL runs in player-only mode without screen capture or gfxinfo UI frame capture.',
  dropped_frames:
    'Neither logcat nor dumpsys media.metrics emits dropped-frame counts for the lab build during TCL suite runs (requests 548, 551 and 556).',
}

export const DEVICE_PROFILES: Readonly<Record<DeviceId, DeviceProfile>> = {
  firestick2: {
    id: 'firestick2',
    label: 'Fire TV Stick (pilot unit: firestick2)',
    clientColumn: 'Fire TV (firestick2)',
    historyKey: 'firestick2',
    formFactor: 'tv',
    inputMode: 'key',
    responseMetric: 'key_response',
    playerOnly: false,
    allowScreenCapture: true,
    requiresHdmiCecIsolation: true,
    temperatureSupported: deviceReportsTemperature('firestick2'),
    minApiLevel: 25,
    refreshRateHz: 60,
    supportedFlows: FLOWS,
    flowMetrics: FIRE_TV_FLOW_METRICS,
    unsupportedMetrics: FIRE_TV_UNSUPPORTED,
    provisionalNoiseFloors: [
      {
        flow: 'app_start',
        metric: 'app_start_usable',
        floorMs: 50,
        exploratory: true,
        sameBuildMaxMs: 43,
      },
    ],
    noiseCalibration: UNCALIBRATED_DEFAULT,
  },
  firestick: {
    id: 'firestick',
    label: 'Fire TV Stick (1st lab stick: firestick)',
    clientColumn: 'Fire TV (firestick)',
    historyKey: 'firestick',
    formFactor: 'tv',
    inputMode: 'key',
    responseMetric: 'key_response',
    playerOnly: false,
    allowScreenCapture: true,
    requiresHdmiCecIsolation: true,
    temperatureSupported: deviceReportsTemperature('firestick'),
    minApiLevel: 25,
    refreshRateHz: 60,
    supportedFlows: FLOWS,
    flowMetrics: FIRE_TV_FLOW_METRICS,
    unsupportedMetrics: FIRE_TV_UNSUPPORTED,
    provisionalNoiseFloors: [],
    noiseCalibration: UNCALIBRATED_DEFAULT,
  },
  redmi: {
    id: 'redmi',
    label: 'Redmi Note 11 Pro (touch phone: redmi)',
    clientColumn: 'Phone Android (redmi)',
    historyKey: 'redmi',
    formFactor: 'phone',
    inputMode: 'touch',
    responseMetric: 'touch_response',
    playerOnly: false,
    allowScreenCapture: true,
    requiresHdmiCecIsolation: false,
    temperatureSupported: deviceReportsTemperature('redmi'),
    minApiLevel: 28,
    refreshRateHz: 120,
    supportedFlows: FLOWS,
    flowMetrics: REDMI_FLOW_METRICS,
    unsupportedMetrics: REDMI_UNSUPPORTED,
    provisionalNoiseFloors: [
      { flow: 'app_start', metric: 'app_start_usable', floorMs: 100 },
      { flow: 'navigation', metric: 'touch_response', floorMs: 100 },
      { flow: 'play_to_picture', metric: 'watch_to_frame', floorMs: 1100 },
    ],
    noiseCalibration: UNCALIBRATED_DEFAULT,
  },
  tcl: {
    id: 'tcl',
    label: 'TCL Android TV / Google TV (player-only: tcl)',
    clientColumn: 'Android TV / Google TV (tcl)',
    historyKey: 'tcl',
    formFactor: 'tv',
    inputMode: 'key',
    responseMetric: null,
    playerOnly: true,
    allowScreenCapture: false,
    requiresHdmiCecIsolation: false,
    temperatureSupported: deviceReportsTemperature('tcl'),
    minApiLevel: 28,
    refreshRateHz: 60,
    supportedFlows: ['play_to_picture', 'seek', 'source_switch'],
    flowMetrics: TCL_FLOW_METRICS,
    unsupportedMetrics: TCL_UNSUPPORTED,
    provisionalNoiseFloors: [
      { flow: 'play_to_picture', metric: 'watch_to_frame', floorMs: 1300 },
    ],
    noiseCalibration: UNCALIBRATED_DEFAULT,
  },
}

const DEVICE_ID_SET = new Set<string>(DEVICE_IDS)

export function isDeviceId(value: string): value is DeviceId {
  return DEVICE_ID_SET.has(value)
}

export function getDeviceProfile(deviceId: string): DeviceProfile {
  if (!isDeviceId(deviceId)) {
    throw new Error(
      `Unknown device "${deviceId}". Expected one of: ${DEVICE_IDS.join(', ')}`,
    )
  }
  return DEVICE_PROFILES[deviceId]
}

/** Build a strictly model-scoped history key so `firestick` and `firestick2`
 * (and distinct hardware models) never share or merge history series. */
export function buildHistoryKey(
  deviceId: DeviceId,
  hardwareModel?: string,
): string {
  const cleanModel = hardwareModel?.trim()
  if (!cleanModel || cleanModel.toLowerCase() === 'unknown') {
    return deviceId
  }
  return `${deviceId}/${cleanModel}`
}

/** Return true only when two results belong to the exact same device profile
 * and hardware model history series. */
export function sameDeviceHistory(
  a: Pick<DeviceInfo, 'id' | 'model' | 'historyKey'> & { readonly os?: string },
  b: Pick<DeviceInfo, 'id' | 'model' | 'historyKey'> & { readonly os?: string },
): boolean {
  if (a.historyKey && b.historyKey) {
    return a.historyKey === b.historyKey
  }
  if (a.id !== undefined || b.id !== undefined) {
    return a.id === b.id && a.model === b.model
  }
  return a.model === b.model
}

/** Return the calibrated noise floor for `metric`, or `null` if the device or
 * metric has not been calibrated yet. */
export function getNoiseFloor(
  calibration: DeviceNoiseCalibration | undefined,
  metric: DeviceMetric,
): number | null {
  if (!calibration || calibration.status !== 'calibrated') return null
  const floor = calibration.floors[metric]
  if (typeof floor !== 'number' || !Number.isFinite(floor) || floor < 0) {
    return null
  }
  return floor
}

export function isMetricCalibrated(
  calibration: DeviceNoiseCalibration | undefined,
  metric: DeviceMetric,
): boolean {
  return getNoiseFloor(calibration, metric) !== null
}

/** Canonical flows that produce each metric across the suite. */
const METRIC_FLOWS: Readonly<Record<DeviceMetric, readonly DeviceFlow[]>> = {
  app_start_usable: ['app_start'],
  key_response: ['navigation', 'back'],
  touch_response: ['navigation', 'back'],
  late_frames: ['navigation'],
  late_frame_rate: ['navigation'],
  play_to_picture: ['play_to_picture'],
  watch_to_frame: ['play_to_picture'],
  watch_to_ready: ['play_to_picture'],
  watch_to_motion: ['play_to_picture'],
  stalls: ['play_to_picture'],
  stall_time: ['play_to_picture'],
  dropped_frames: ['play_to_picture'],
  switch_time: ['source_switch'],
  seek_time: ['seek'],
  memory: ['play_to_picture', 'back'],
}

function parityCellFor(deviceId: DeviceId, metric: DeviceMetric): ParityCell {
  const profile = DEVICE_PROFILES[deviceId]
  const unsupportedReason = profile.unsupportedMetrics[metric]
  if (unsupportedReason) {
    return {
      supported: false,
      mode: 'unsupported',
      reason: unsupportedReason,
    }
  }
  if (metric === 'play_to_picture')
    return {
      supported: false,
      mode: 'unsupported',
      reason: 'Historical readiness or codec estimate only (#6209).',
    }
  if (metric === 'key_response') {
    return {
      supported: true,
      mode: 'key',
      note: 'D-pad remote keyevents; RingTiming / gfxinfo framestats.',
    }
  }
  if (metric === 'touch_response') {
    return {
      supported: true,
      mode: 'touch',
      note: 'Touch taps, swipes and edge-back; TouchTiming / gfxinfo framestats.',
    }
  }
  if (
    metric === 'watch_to_frame' ||
    metric === 'watch_to_ready' ||
    metric === 'watch_to_motion' ||
    metric === 'stalls' ||
    metric === 'stall_time' ||
    metric === 'dropped_frames' ||
    metric === 'switch_time' ||
    metric === 'seek_time'
  ) {
    return {
      supported: true,
      mode: 'player',
      note: profile.playerOnly
        ? 'Player logcat only (FinderOpening / Media3); no screen capture.'
        : 'Player logcat (FinderOpening / Media3).',
    }
  }
  if (metric === 'memory') {
    return {
      supported: true,
      mode: profile.playerOnly ? 'player' : 'system',
      note: profile.playerOnly
        ? 'dumpsys meminfo TOTAL PSS during playback (player-only, no screen capture).'
        : 'dumpsys meminfo TOTAL PSS.',
    }
  }
  if (metric === 'app_start_usable') {
    return {
      supported: true,
      mode: 'system',
      note: 'Cold am start -W TotalTime/WaitTime.',
    }
  }
  return {
    supported: true,
    mode: 'system',
    note: `dumpsys gfxinfo framestats (${profile.refreshRateHz} Hz budget).`,
  }
}

/** Explicit multi-device parity matrix covering every canonical metric across
 * `firestick2`, `firestick`, `redmi` and `tcl`, with every exclusion justified. */
export const DEVICE_PARITY_MATRIX: readonly DeviceParityRow[] = (
  Object.keys(METRIC_UNITS) as DeviceMetric[]
).map((metric) => ({
  metric,
  unit: METRIC_UNITS[metric],
  flows: METRIC_FLOWS[metric],
  devices: {
    firestick2: parityCellFor('firestick2', metric),
    firestick: parityCellFor('firestick', metric),
    redmi: parityCellFor('redmi', metric),
    tcl: parityCellFor('tcl', metric),
  },
}))

/** Render `DEVICE_PARITY_MATRIX` as a Markdown table suitable for PR bodies and
 * reports (#5896). */
export function formatParityMatrixMarkdown(): string {
  const header = [
    '| Metric | Unit | Flows | firestick2 (Fire TV) | firestick (Fire TV 1st) | redmi (Android Phone) | tcl (Android TV / Google TV) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ]
  const rows = DEVICE_PARITY_MATRIX.map((row) => {
    const cells = DEVICE_IDS.map((id) => {
      const cell = row.devices[id]
      return cell.supported
        ? `Supported (${cell.mode}): ${cell.note}`
        : `Unsupported: ${cell.reason}`
    })
    return `| \`${row.metric}\` | \`${row.unit}\` | ${row.flows.join(', ')} | ${cells.join(' | ')} |`
  })
  return [...header, ...rows].join('\n')
}
