// Versioned result schema and strict validator for the fixed device suite
// (#5891, #5893). Plain `node` runs scripts that import this, so only erasable
// TypeScript syntax is used.

import { findForbiddenContent, type TextContext } from './privacy.ts'

export const RESULT_SCHEMA_VERSION = 1 as const

export const DEVICE_IDS = ['firestick2', 'firestick', 'redmi', 'tcl'] as const
export type DeviceId = (typeof DEVICE_IDS)[number]

export const FLOWS = [
  'app_start',
  'navigation',
  'play_to_picture',
  'seek',
  'source_switch',
  'back',
] as const

export type DeviceFlow = (typeof FLOWS)[number]

/** Canonical unit per metric so results across runs share one scale. */
export const METRIC_UNITS = {
  app_start_usable: 'ms',
  key_response: 'ms',
  touch_response: 'ms',
  late_frames: 'count',
  late_frame_rate: 'percent',
  // Historical SUITE_MARK to link opened or codec estimate (#6209).
  play_to_picture: 'ms',
  watch_to_frame: 'ms',
  watch_to_ready: 'ms',
  watch_to_motion: 'ms',
  stalls: 'count',
  stall_time: 'ms',
  dropped_frames: 'count',
  switch_time: 'ms',
  seek_time: 'ms',
  memory: 'MiB',
} as const

export type DeviceMetric = keyof typeof METRIC_UNITS
export type MetricUnit = (typeof METRIC_UNITS)[DeviceMetric]

export const VERDICTS = [
  'passed',
  'regressed',
  'inconclusive',
  'not_run',
] as const

export type Verdict = (typeof VERDICTS)[number]

export const RUN_STATUSES = ['completed', 'interrupted', 'not_run'] as const
export type RunStatus = (typeof RUN_STATUSES)[number]

export type BuildRole = 'base' | 'candidate'
export type PairNumber = 1 | 2 | 3
export type PairOrder =
  | readonly ['base', 'candidate']
  | readonly ['candidate', 'base']

/** Planned alternating execution order across the three pairs (#5726). */
export const PLANNED_PAIR_ORDERS: readonly [PairOrder, PairOrder, PairOrder] = [
  ['base', 'candidate'],
  ['candidate', 'base'],
  ['base', 'candidate'],
]

export type BuildRef = {
  readonly id: string
  readonly version?: string
  readonly commit?: string
}

export type DeviceInfo = {
  readonly id?: DeviceId
  readonly model: string
  readonly os: string
  readonly historyKey?: string
}

/** Raw measurement for one build run. Missing samples or temperature are
 * always `null`, never `0`. */
export type BuildRun = {
  readonly samples: readonly (number | null)[]
  readonly temperatureC: number | null
  readonly missingReason?: string
}

/** One planned pair in actual execution order. Survivors are never rematched. */
export type MeasurementPair = {
  readonly pair: PairNumber
  readonly order: PairOrder
  readonly base: BuildRun | null
  readonly candidate: BuildRun | null
}

export type DeviceMeasurementInput = {
  readonly schemaVersion: typeof RESULT_SCHEMA_VERSION
  readonly device: DeviceInfo
  readonly builds: {
    readonly base: BuildRef
    readonly candidate: BuildRef
  }
  readonly flow: DeviceFlow
  readonly metric: DeviceMetric
  readonly unit: MetricUnit
  readonly status: RunStatus
  readonly controls?: readonly (BuildRun | null)[]
  readonly pairs: readonly MeasurementPair[]
  readonly statusReason?: string
}

export type MissingDatum = {
  readonly scope: 'run' | 'control' | 'pair'
  readonly pair?: PairNumber
  readonly build?: BuildRole
  readonly field: 'run' | 'samples' | 'temperature' | 'order'
  readonly reason: string
}

export type PairComparison = {
  readonly pair: PairNumber
  readonly order: PairOrder
  readonly baseValue: number | null
  readonly candidateValue: number | null
  readonly delta: number | null
  readonly exceedsNoise: boolean | null
}

export type DeviceRunResult = {
  readonly schemaVersion: typeof RESULT_SCHEMA_VERSION
  readonly device: DeviceInfo
  readonly builds: {
    readonly base: BuildRef
    readonly candidate: BuildRef
  }
  readonly flow: DeviceFlow
  readonly metric: DeviceMetric
  readonly unit: MetricUnit
  readonly status: RunStatus
  readonly controls?: readonly (BuildRun | null)[]
  readonly pairs: readonly MeasurementPair[]
  readonly verdict: Verdict
  readonly reason: string
  readonly gating?: boolean
  readonly noise: number | null
  readonly comparisons: readonly PairComparison[]
  readonly exceedingPairs: number
  readonly missing: readonly MissingDatum[]
}

export type ValidationOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly string[] }

export class DeviceResultValidationError extends Error {
  readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`Invalid device suite result: ${issues.join('; ')}`)
    this.name = 'DeviceResultValidationError'
    this.issues = issues
  }
}

const SAFE_BUILD_ID_RE = /^[A-Za-z0-9._+-]{1,64}$/
const GIT_COMMIT_RE = /^[0-9a-f]{7,40}$/i
const DEVICE_ID_SET = new Set<string>(DEVICE_IDS)
const FLOW_SET = new Set<string>(FLOWS)
const VERDICT_SET = new Set<string>(VERDICTS)
const STATUS_SET = new Set<string>(RUN_STATUSES)
const INPUT_KEYS = new Set([
  'schemaVersion',
  'device',
  'builds',
  'flow',
  'metric',
  'unit',
  'status',
  'controls',
  'pairs',
  'statusReason',
])
const RESULT_KEYS = new Set([
  ...INPUT_KEYS,
  'verdict',
  'reason',
  'gating',
  'noise',
  'comparisons',
  'exceedingPairs',
  'missing',
])
const DEVICE_KEYS = new Set(['id', 'model', 'os', 'historyKey'])
const BUILDS_KEYS = new Set(['base', 'candidate'])
const BUILD_REF_KEYS = new Set(['id', 'version', 'commit'])
const BUILD_RUN_KEYS = new Set(['samples', 'temperatureC', 'missingReason'])
const PAIR_KEYS = new Set(['pair', 'order', 'base', 'candidate'])
const COMPARISON_KEYS = new Set([
  'pair',
  'order',
  'baseValue',
  'candidateValue',
  'delta',
  'exceedsNoise',
])
const MISSING_KEYS = new Set(['scope', 'pair', 'build', 'field', 'reason'])

function asRecord(
  value: unknown,
  path: string,
  allowed: ReadonlySet<string>,
  issues: string[],
): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    issues.push(`${path} must be an object`)
    return null
  }
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      issues.push(`${path}.${key} is not allowed`)
    }
  }
  return record
}

function checkSafeString(
  value: unknown,
  path: string,
  issues: string[],
  context: TextContext = 'general',
): value is string {
  if (typeof value !== 'string' || !value.trim()) {
    issues.push(`${path} must be a non-empty string`)
    return false
  }
  const forbidden = findForbiddenContent(value, context)
  if (forbidden) {
    issues.push(`${path} contains forbidden ${forbidden}`)
    return false
  }
  return true
}

function checkBuildRef(value: unknown, path: string, issues: string[]) {
  const record = asRecord(value, path, BUILD_REF_KEYS, issues)
  if (!record) return
  if (checkSafeString(record['id'], `${path}.id`, issues, 'build')) {
    if (!SAFE_BUILD_ID_RE.test(record['id'])) {
      issues.push(`${path}.id has invalid characters`)
    }
  }
  if (record['version'] !== undefined) {
    if (
      checkSafeString(record['version'], `${path}.version`, issues, 'build') &&
      !SAFE_BUILD_ID_RE.test(record['version'])
    ) {
      issues.push(`${path}.version has invalid characters`)
    }
  }
  if (record['commit'] !== undefined) {
    if (
      typeof record['commit'] !== 'string' ||
      !GIT_COMMIT_RE.test(record['commit'])
    ) {
      issues.push(`${path}.commit must be a 7-40 character hex commit hash`)
    }
  }
}

function checkBuildRun(value: unknown, path: string, issues: string[]) {
  if (value === null) return
  const record = asRecord(value, path, BUILD_RUN_KEYS, issues)
  if (!record) return
  if (!Array.isArray(record['samples'])) {
    issues.push(`${path}.samples must be an array`)
  } else {
    for (let i = 0; i < record['samples'].length; i++) {
      const sample = record['samples'][i]
      if (sample === null) continue
      if (
        typeof sample !== 'number' ||
        !Number.isFinite(sample) ||
        sample < 0
      ) {
        issues.push(
          `${path}.samples[${i}] must be a non-negative number or null`,
        )
      }
    }
  }
  const temp = record['temperatureC']
  if (
    temp !== null &&
    (typeof temp !== 'number' ||
      !Number.isFinite(temp) ||
      temp < -20 ||
      temp > 150)
  ) {
    issues.push(`${path}.temperatureC must be a finite Celsius reading or null`)
  }
  if (record['missingReason'] !== undefined) {
    checkSafeString(record['missingReason'], `${path}.missingReason`, issues)
  }
}

function checkPairOrder(value: unknown, path: string, issues: string[]) {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !(
      (value[0] === 'base' && value[1] === 'candidate') ||
      (value[0] === 'candidate' && value[1] === 'base')
    )
  ) {
    issues.push(
      `${path} must be ['base', 'candidate'] or ['candidate', 'base']`,
    )
  }
}

function checkPairs(value: unknown, status: unknown, issues: string[]) {
  if (!Array.isArray(value)) {
    issues.push('pairs must be an array')
    return
  }
  if (value.length > 3) issues.push('pairs must contain at most 3 items')
  if (status === 'not_run' && value.length > 0) {
    issues.push('not_run results must not contain pairs')
  }
  const seen = new Set<number>()
  for (let i = 0; i < value.length; i++) {
    const pair = asRecord(value[i], `pairs[${i}]`, PAIR_KEYS, issues)
    if (!pair) continue
    const num = pair['pair']
    if (num !== 1 && num !== 2 && num !== 3) {
      issues.push(`pairs[${i}].pair must be 1, 2 or 3`)
    } else if (seen.has(num)) {
      issues.push(`pairs[${i}].pair duplicates pair ${num}`)
    } else {
      seen.add(num)
    }
    checkPairOrder(pair['order'], `pairs[${i}].order`, issues)
    checkBuildRun(pair['base'], `pairs[${i}].base`, issues)
    checkBuildRun(pair['candidate'], `pairs[${i}].candidate`, issues)
  }
}

function checkCommonFields(record: Record<string, unknown>, issues: string[]) {
  if (record['schemaVersion'] !== RESULT_SCHEMA_VERSION) {
    issues.push(`schemaVersion must be ${RESULT_SCHEMA_VERSION}`)
  }
  const device = asRecord(record['device'], 'device', DEVICE_KEYS, issues)
  if (device) {
    let validDeviceId: string | null = null
    if (device['id'] !== undefined) {
      if (
        typeof device['id'] !== 'string' ||
        !DEVICE_ID_SET.has(device['id'])
      ) {
        issues.push(`device.id must be one of: ${DEVICE_IDS.join(', ')}`)
      } else {
        validDeviceId = device['id']
      }
    }
    checkSafeString(device['model'], 'device.model', issues)
    checkSafeString(device['os'], 'device.os', issues, 'os')
    if (device['historyKey'] !== undefined) {
      if (
        checkSafeString(device['historyKey'], 'device.historyKey', issues) &&
        validDeviceId !== null &&
        device['historyKey'] !== validDeviceId &&
        !device['historyKey'].startsWith(`${validDeviceId}/`)
      ) {
        issues.push(
          `device.historyKey must stay scoped under device.id "${validDeviceId}"`,
        )
      }
    }
  }
  const builds = asRecord(record['builds'], 'builds', BUILDS_KEYS, issues)
  if (builds) {
    checkBuildRef(builds['base'], 'builds.base', issues)
    checkBuildRef(builds['candidate'], 'builds.candidate', issues)
  }
  if (typeof record['flow'] !== 'string' || !FLOW_SET.has(record['flow'])) {
    issues.push('flow must be a canonical device flow')
  }
  const metric = record['metric']
  if (typeof metric !== 'string' || !(metric in METRIC_UNITS)) {
    issues.push('metric must be a canonical device metric')
  } else {
    const expectedUnit = METRIC_UNITS[metric as DeviceMetric]
    if (record['unit'] !== expectedUnit) {
      issues.push(`unit for ${metric} must be ${expectedUnit}`)
    }
  }
  if (
    typeof record['status'] !== 'string' ||
    !STATUS_SET.has(record['status'])
  ) {
    issues.push('status must be completed, interrupted or not_run')
  }
  if (record['statusReason'] !== undefined) {
    checkSafeString(record['statusReason'], 'statusReason', issues)
  }
  if (record['controls'] !== undefined) {
    if (!Array.isArray(record['controls']) || record['controls'].length > 3) {
      issues.push('controls must be an array of at most 3 runs')
    } else {
      if (record['status'] === 'not_run' && record['controls'].length > 0) {
        issues.push('not_run results must not contain controls')
      }
      for (let i = 0; i < record['controls'].length; i++) {
        checkBuildRun(record['controls'][i], `controls[${i}]`, issues)
      }
    }
  }
  checkPairs(record['pairs'], record['status'], issues)
}

function checkComparisons(value: unknown, issues: string[]) {
  if (!Array.isArray(value)) {
    issues.push('comparisons must be an array')
    return
  }
  for (let i = 0; i < value.length; i++) {
    const item = asRecord(
      value[i],
      `comparisons[${i}]`,
      COMPARISON_KEYS,
      issues,
    )
    if (!item) continue
    if (item['pair'] !== 1 && item['pair'] !== 2 && item['pair'] !== 3) {
      issues.push(`comparisons[${i}].pair must be 1, 2 or 3`)
    }
    checkPairOrder(item['order'], `comparisons[${i}].order`, issues)
    for (const field of ['baseValue', 'candidateValue', 'delta'] as const) {
      const n = item[field]
      if (n !== null && (typeof n !== 'number' || !Number.isFinite(n))) {
        issues.push(
          `comparisons[${i}].${field} must be a finite number or null`,
        )
      }
    }
    const exceeds = item['exceedsNoise']
    if (exceeds !== null && typeof exceeds !== 'boolean') {
      issues.push(`comparisons[${i}].exceedsNoise must be a boolean or null`)
    }
  }
}

function checkMissingList(value: unknown, issues: string[]): number {
  if (!Array.isArray(value)) {
    issues.push('missing must be an array')
    return 0
  }
  for (let i = 0; i < value.length; i++) {
    const item = asRecord(value[i], `missing[${i}]`, MISSING_KEYS, issues)
    if (!item) continue
    if (
      item['scope'] !== 'run' &&
      item['scope'] !== 'control' &&
      item['scope'] !== 'pair'
    ) {
      issues.push(`missing[${i}].scope must be run, control or pair`)
    }
    if (
      item['pair'] !== undefined &&
      item['pair'] !== 1 &&
      item['pair'] !== 2 &&
      item['pair'] !== 3
    ) {
      issues.push(`missing[${i}].pair must be 1, 2 or 3`)
    }
    if (
      item['build'] !== undefined &&
      item['build'] !== 'base' &&
      item['build'] !== 'candidate'
    ) {
      issues.push(`missing[${i}].build must be base or candidate`)
    }
    if (
      item['field'] !== 'run' &&
      item['field'] !== 'samples' &&
      item['field'] !== 'temperature' &&
      item['field'] !== 'order'
    ) {
      issues.push(
        `missing[${i}].field must be run, samples, temperature or order`,
      )
    }
    checkSafeString(item['reason'], `missing[${i}].reason`, issues)
  }
  return value.length
}

/** Devices whose thermal sensors cannot be read over adb. On `tcl` the sysfs
 * zones deny access, `dumpsys battery` says 0 and `dumpsys thermalservice`
 * repeats 78.0 for every sensor. `firestick2` said 2.5 on every read (#5895). */
const DEVICES_WITHOUT_TEMPERATURE: ReadonlySet<DeviceId> = new Set([
  'tcl',
  'firestick2',
])

/** Whether a complete run on this device must carry a temperature. */
export function deviceReportsTemperature(id: DeviceId | undefined): boolean {
  return id === undefined || !DEVICES_WITHOUT_TEMPERATURE.has(id)
}

function hasIncompleteData(result: DeviceRunResult): boolean {
  if (result.status !== 'completed' || result.pairs.length !== 3) return true
  if (result.controls !== undefined && result.controls.length !== 3) {
    return true
  }
  const runs: (BuildRun | null)[] = [
    ...(result.controls ?? []),
    ...result.pairs.flatMap((pair) => [pair.base, pair.candidate]),
  ]
  return runs.some(
    (run) =>
      run === null ||
      run.samples.length === 0 ||
      run.samples.some((sample) => sample === null) ||
      (run.temperatureC === null && deviceReportsTemperature(result.device.id)),
  )
}

export function validateDeviceInput(
  value: unknown,
): ValidationOutcome<DeviceMeasurementInput> {
  const issues: string[] = []
  const record = asRecord(value, 'input', INPUT_KEYS, issues)
  if (record) checkCommonFields(record, issues)
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: value as DeviceMeasurementInput }
}

export function validateDeviceResult(
  value: unknown,
): ValidationOutcome<DeviceRunResult> {
  const issues: string[] = []
  const record = asRecord(value, 'result', RESULT_KEYS, issues)
  if (record) {
    checkCommonFields(record, issues)
    if (
      typeof record['verdict'] !== 'string' ||
      !VERDICT_SET.has(record['verdict'])
    ) {
      issues.push('verdict must be passed, regressed, inconclusive or not_run')
    }
    checkSafeString(record['reason'], 'reason', issues)
    if (
      record['gating'] !== undefined &&
      typeof record['gating'] !== 'boolean'
    ) {
      issues.push('gating must be a boolean')
    }
    const noise = record['noise']
    if (
      noise !== null &&
      (typeof noise !== 'number' || !Number.isFinite(noise) || noise < 0)
    ) {
      issues.push('noise must be a non-negative number or null')
    }
    const exceeding = record['exceedingPairs']
    if (
      typeof exceeding !== 'number' ||
      !Number.isInteger(exceeding) ||
      exceeding < 0 ||
      exceeding > 3
    ) {
      issues.push('exceedingPairs must be an integer between 0 and 3')
    }
    checkComparisons(record['comparisons'], issues)
    const missingCount = checkMissingList(record['missing'], issues)
    if (
      issues.length === 0 &&
      record['gating'] === false &&
      record['verdict'] === 'regressed'
    ) {
      issues.push('non-gating result cannot have verdict regressed')
    }
    if (
      issues.length === 0 &&
      (record['verdict'] === 'passed' || record['verdict'] === 'regressed') &&
      (missingCount > 0 || hasIncompleteData(record as DeviceRunResult))
    ) {
      issues.push(
        `result cannot be ${record['verdict']} with missing or incomplete data`,
      )
    }
  }
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: value as DeviceRunResult }
}

export function parseDeviceResult(json: string): DeviceRunResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new DeviceResultValidationError(['invalid JSON'])
  }
  const outcome = validateDeviceResult(parsed)
  if (!outcome.ok) throw new DeviceResultValidationError(outcome.issues)
  return outcome.value
}
