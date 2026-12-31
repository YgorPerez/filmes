// Paired verdict logic for the fixed device suite (#5891, #5893).
// Reuses the 3-pair alternating comparison and conservative noise envelope
// from #5726 (`scripts/lab-regression/index.ts`) and non-rematching rules from
// `scripts/paired-playback-report.ts`.

import { getNoiseFloor, type DeviceNoiseCalibration } from './devices.ts'
import {
  DeviceResultValidationError,
  validateDeviceInput,
  type BuildRole,
  type BuildRun,
  type DeviceMeasurementInput,
  type DeviceRunResult,
  type MissingDatum,
  type PairComparison,
  type PairNumber,
  type PairOrder,
} from './schema.ts'

const EPSILON = 1e-9
const EXPECTED_PAIRS: readonly PairNumber[] = [1, 2, 3]

/** Median of a non-empty array of finite numbers. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]!
  return (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** Whether three consecutive pair orders strictly alternate build order. */
export function isAlternatingOrder(orders: readonly PairOrder[]): boolean {
  if (orders.length !== 3) return false
  return orders[0]![0] !== orders[1]![0] && orders[1]![0] !== orders[2]![0]
}

/** Conservative envelope of absolute differences between repeat `base` runs. */
export function measureNoise(
  baseValues: readonly number[],
  controlValues?: readonly number[],
): number {
  const baseSpread = Math.max(...baseValues) - Math.min(...baseValues)
  if (!controlValues || controlValues.length === 0) return baseSpread
  const controlEnvelope = Math.max(
    ...baseValues.map((value, index) =>
      Math.abs(value - controlValues[index]!),
    ),
  )
  return Math.max(baseSpread, controlEnvelope)
}

/** Compare paired base/candidate summaries against measured noise.
 * A regression requires a strict loss above noise in at least 2 of 3 pairs. */
export function comparePairs(
  pairs: readonly { base: number; candidate: number }[],
  noise: number,
) {
  const deltas = pairs.map(({ base, candidate }) => candidate - base)
  const exceedsNoise = deltas.map((delta) => delta - noise > EPSILON)
  const exceedingPairs = exceedsNoise.filter(Boolean).length
  return {
    deltas,
    exceedsNoise,
    exceedingPairs,
    regressed: exceedingPairs >= 2,
  }
}

function summarizeRun(
  run: BuildRun | null,
  slot: { scope: 'control' | 'pair'; pair: PairNumber; build: BuildRole },
  missing: MissingDatum[],
  requireTemperature: boolean,
): number | null {
  if (run === null) {
    missing.push({
      ...slot,
      field: 'run',
      reason:
        slot.scope === 'control' ? 'missing_control_run' : 'missing_build_run',
    })
    return null
  }
  let value: number | null = null
  if (run.samples.length === 0) {
    missing.push({
      ...slot,
      field: 'samples',
      reason: run.missingReason ?? 'empty_samples',
    })
  } else if (run.samples.some((sample) => sample === null)) {
    missing.push({
      ...slot,
      field: 'samples',
      reason: run.missingReason ?? 'missing_sample',
    })
  } else {
    value = median(run.samples as readonly number[])
  }
  if (requireTemperature && run.temperatureC === null) {
    missing.push({
      ...slot,
      field: 'temperature',
      reason: run.missingReason ?? 'missing_temperature',
    })
  }
  return value
}

function collectControls(
  controls: readonly (BuildRun | null)[] | undefined,
  missing: MissingDatum[],
  requireTemperature: boolean,
): number[] | undefined {
  if (controls === undefined) return undefined
  const values: number[] = []
  for (const pair of EXPECTED_PAIRS) {
    const value = summarizeRun(
      controls[pair - 1] ?? null,
      { scope: 'control', pair, build: 'base' },
      missing,
      requireTemperature,
    )
    if (value !== null) values.push(value)
  }
  return values.length === EXPECTED_PAIRS.length ? values : undefined
}

function collectComparisons(
  input: DeviceMeasurementInput,
  missing: MissingDatum[],
  requireTemperature: boolean,
): PairComparison[] {
  const seenPairs = new Set<PairNumber>()
  const comparisons: PairComparison[] = input.pairs.map((pair) => {
    seenPairs.add(pair.pair)
    const baseValue = summarizeRun(
      pair.base,
      { scope: 'pair', pair: pair.pair, build: 'base' },
      missing,
      requireTemperature,
    )
    const candidateValue = summarizeRun(
      pair.candidate,
      { scope: 'pair', pair: pair.pair, build: 'candidate' },
      missing,
      requireTemperature,
    )
    return {
      pair: pair.pair,
      order: pair.order,
      baseValue,
      candidateValue,
      delta:
        baseValue !== null && candidateValue !== null
          ? candidateValue - baseValue
          : null,
      exceedsNoise: null,
    }
  })
  for (const expected of EXPECTED_PAIRS) {
    if (!seenPairs.has(expected)) {
      missing.push({
        scope: 'pair',
        pair: expected,
        field: 'run',
        reason: 'missing_pair',
      })
    }
  }
  return comparisons
}

function inconclusiveReason(
  input: DeviceMeasurementInput,
  missing: readonly MissingDatum[],
): string {
  if (input.status === 'interrupted') {
    return input.statusReason?.trim() || 'interrupted'
  }
  if (missing.some((entry) => entry.field === 'samples')) {
    return 'missing_samples'
  }
  const missingRun = missing.find((entry) => entry.field === 'run')
  if (missingRun) return missingRun.reason
  if (missing.some((entry) => entry.field === 'temperature')) {
    return 'missing_temperature'
  }
  return missing[0]?.reason ?? 'incomplete_run'
}

export type JudgeDeviceRunOptions = {
  /** Optional measured noise profile for the target device (#5896).
   * When provided and uncalibrated (or missing this metric's floor), the run
   * stays informative (`gating: false`, never `regressed`). */
  readonly calibration?: DeviceNoiseCalibration
  /** Whether a run without a temperature is incomplete. Defaults to `true`;
   * `false` is for devices whose sensors cannot be read (#5895). */
  readonly requireTemperature?: boolean
}

function buildResult(
  input: DeviceMeasurementInput,
  outcome: {
    verdict: DeviceRunResult['verdict']
    reason: string
    gating: boolean
    noise: number | null
    comparisons: readonly PairComparison[]
    exceedingPairs: number
    missing: readonly MissingDatum[]
  },
): DeviceRunResult {
  return {
    schemaVersion: input.schemaVersion,
    device: input.device,
    builds: input.builds,
    flow: input.flow,
    metric: input.metric,
    unit: input.unit,
    status: input.status,
    ...(input.controls !== undefined ? { controls: input.controls } : {}),
    pairs: input.pairs,
    ...outcome,
  }
}

function judgeCompletePairs(
  input: DeviceMeasurementInput,
  comparisons: readonly PairComparison[],
  controlValues: readonly number[] | undefined,
  calibration: { readonly calibrated: boolean; readonly floor: number },
): DeviceRunResult {
  if (!isAlternatingOrder(input.pairs.map((pair) => pair.order))) {
    return buildResult(input, {
      verdict: 'inconclusive',
      reason: 'order_not_alternated',
      gating: calibration.calibrated,
      noise: null,
      comparisons,
      exceedingPairs: 0,
      missing: [
        { scope: 'run', field: 'order', reason: 'order_not_alternated' },
      ],
    })
  }
  const baseValues = comparisons.map((item) => item.baseValue!)
  const candidateValues = comparisons.map((item) => item.candidateValue!)
  const alignedControls = controlValues
    ? comparisons.map((item) => controlValues[item.pair - 1]!)
    : undefined
  const runNoise = measureNoise(baseValues, alignedControls)
  const noise = calibration.calibrated
    ? Math.max(runNoise, calibration.floor)
    : runNoise
  const compared = comparePairs(
    baseValues.map((base, index) => ({
      base,
      candidate: candidateValues[index]!,
    })),
    noise,
  )
  const scoredComparisons = comparisons.map((item, index) => ({
    ...item,
    delta: compared.deltas[index]!,
    exceedsNoise: compared.exceedsNoise[index]!,
  }))
  if (!calibration.calibrated) {
    return buildResult(input, {
      verdict: 'inconclusive',
      reason: 'uncalibrated_device_noise',
      gating: false,
      noise,
      comparisons: scoredComparisons,
      exceedingPairs: compared.exceedingPairs,
      missing: [],
    })
  }
  return buildResult(input, {
    verdict: compared.regressed ? 'regressed' : 'passed',
    reason: compared.regressed ? 'loss_above_noise' : 'within_noise',
    gating: true,
    noise,
    comparisons: scoredComparisons,
    exceedingPairs: compared.exceedingPairs,
    missing: [],
  })
}

export function judgeDeviceRun(
  input: DeviceMeasurementInput,
  options: JudgeDeviceRunOptions = {},
): DeviceRunResult {
  const checked = validateDeviceInput(input)
  if (!checked.ok) throw new DeviceResultValidationError(checked.issues)

  const calibrationFloor =
    options.calibration === undefined
      ? 0
      : getNoiseFloor(options.calibration, input.metric)
  const calibration = {
    calibrated: calibrationFloor !== null,
    floor: calibrationFloor ?? 0,
  }

  if (
    input.status === 'not_run' ||
    (input.status === 'completed' &&
      input.pairs.length === 0 &&
      input.controls === undefined)
  ) {
    const reason =
      input.statusReason?.trim() ||
      (input.status === 'not_run' ? 'not_run' : 'no_pairs_recorded')
    return buildResult(input, {
      verdict: 'not_run',
      reason,
      gating: calibration.calibrated,
      noise: null,
      comparisons: [],
      exceedingPairs: 0,
      missing: [{ scope: 'run', field: 'run', reason }],
    })
  }

  const missing: MissingDatum[] = []
  if (input.status === 'interrupted') {
    missing.push({
      scope: 'run',
      field: 'run',
      reason: input.statusReason?.trim() || 'interrupted',
    })
  }
  const requireTemperature = options.requireTemperature ?? true
  const controlValues = collectControls(
    input.controls,
    missing,
    requireTemperature,
  )
  const comparisons = collectComparisons(input, missing, requireTemperature)

  if (missing.length > 0) {
    return buildResult(input, {
      verdict: 'inconclusive',
      reason: inconclusiveReason(input, missing),
      gating: calibration.calibrated,
      noise: null,
      comparisons,
      exceedingPairs: 0,
      missing,
    })
  }
  return judgeCompletePairs(input, comparisons, controlValues, calibration)
}
