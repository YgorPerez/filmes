import { describe, expect, it } from 'vite-plus/test'
import {
  judgeDeviceRun,
  RESULT_SCHEMA_VERSION,
  type BuildRun,
  type DeviceMeasurementInput,
  validateDeviceResult,
} from './index.ts'

function run(
  samples: readonly (number | null)[],
  temperatureC: number | null = 41.5,
): BuildRun {
  return { samples, temperatureC }
}

function makeInput(
  overrides: Partial<DeviceMeasurementInput> = {},
): DeviceMeasurementInput {
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    device: { model: 'AFTSS', os: 'Fire OS 7.6.7.1 (API 28)' },
    builds: {
      base: { id: 'finder-1.4.0', version: '1.4.0', commit: '62f1cd6fe' },
      candidate: { id: 'finder-1.4.1', version: '1.4.1', commit: '9a8b7c6d5' },
    },
    flow: 'app_start',
    metric: 'app_start_usable',
    unit: 'ms',
    status: 'completed',
    pairs: [
      {
        pair: 1,
        order: ['base', 'candidate'],
        base: run([1200]),
        candidate: run([1200]),
      },
      {
        pair: 2,
        order: ['candidate', 'base'],
        base: run([1210]),
        candidate: run([1210]),
      },
      {
        pair: 3,
        order: ['base', 'candidate'],
        base: run([1205]),
        candidate: run([1205]),
      },
    ],
    ...overrides,
  }
}

describe('judgeDeviceRun — equal builds and real loss', () => {
  it('passes equal builds and preserves raw samples, order, temperature and schema metadata', () => {
    const input = makeInput({
      builds: {
        base: { id: 'finder-1.4.0', version: '1.4.0', commit: '62f1cd6fe' },
        candidate: {
          id: 'finder-1.4.0',
          version: '1.4.0',
          commit: '62f1cd6fe',
        },
      },
    })

    const result = judgeDeviceRun(input)

    expect(result.schemaVersion).toBe(1)
    expect(result.device).toEqual({
      model: 'AFTSS',
      os: 'Fire OS 7.6.7.1 (API 28)',
    })
    expect(result.flow).toBe('app_start')
    expect(result.metric).toBe('app_start_usable')
    expect(result.unit).toBe('ms')
    expect(result.verdict).toBe('passed')
    expect(result.noise).toBe(10)
    expect(result.exceedingPairs).toBe(0)
    expect(result.missing).toEqual([])
    expect(result.reason).toBe('within_noise')
    expect(result.pairs[1]?.order).toEqual(['candidate', 'base'])
    expect(result.pairs[0]?.base?.samples).toEqual([1200])
    expect(result.pairs[0]?.base?.temperatureC).toBe(41.5)
    expect(result.comparisons.map((item) => item.delta)).toEqual([0, 0, 0])
  })

  it('flags a real loss when at least two of three pairs exceed measured noise', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1200]),
            candidate: run([1240]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1210]),
            candidate: run([1205]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1205]),
            candidate: run([1235]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('regressed')
    expect(result.noise).toBe(10)
    expect(result.exceedingPairs).toBe(2)
    expect(result.comparisons.map((item) => item.delta)).toEqual([40, -5, 30])
    expect(result.comparisons.map((item) => item.exceedsNoise)).toEqual([
      true,
      false,
      true,
    ])
    expect(result.reason).toBe('loss_above_noise')
  })

  it('summarizes multi-sample runs by median while keeping every raw sample', () => {
    const result = judgeDeviceRun(
      makeInput({
        flow: 'navigation',
        metric: 'key_response',
        unit: 'ms',
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([42, 48, 45]),
            candidate: run([70, 74, 72]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([44, 46, 50]),
            candidate: run([75, 71, 73]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([43, 47, 45]),
            candidate: run([69, 75, 71]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('regressed')
    expect(result.noise).toBe(1)
    expect(result.exceedingPairs).toBe(3)
    expect(result.comparisons.map((item) => item.baseValue)).toEqual([
      45, 46, 45,
    ])
    expect(result.comparisons.map((item) => item.candidateValue)).toEqual([
      72, 73, 71,
    ])
    expect(result.pairs[0]?.base?.samples).toEqual([42, 48, 45])
  })
})

describe('judgeDeviceRun — noisy data, controls and alternating order', () => {
  it('does not flag noisy data when pair deltas stay within measured noise', () => {
    const result = judgeDeviceRun(
      makeInput({
        flow: 'play_to_picture',
        metric: 'play_to_picture',
        unit: 'ms',
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([900]),
            candidate: run([980]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1020]),
            candidate: run([940]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([950]),
            candidate: run([1040]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('passed')
    expect(result.noise).toBe(120)
    expect(result.comparisons.map((item) => item.delta)).toEqual([80, -80, 90])
    expect(result.exceedingPairs).toBe(0)
  })

  it('does not regress on a single noisy outlier pair', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1150]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1010]),
            candidate: run([1015]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1005]),
            candidate: run([1010]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('passed')
    expect(result.noise).toBe(10)
    expect(result.exceedingPairs).toBe(1)
  })

  it('reuses the #5726 control-run noise envelope when controls are recorded', () => {
    // Matches scripts/lab-regression/index.test.ts:
    // controls = [800, 800, 800], pair bases = [700, 700, 700] -> noise = 100.
    // candidate = [900, 800, 800] -> deltas = [200, 100, 100] -> only 1 > 100.
    const passed = judgeDeviceRun(
      makeInput({
        controls: [run([800]), run([800]), run([800])],
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([700]),
            candidate: run([900]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([700]),
            candidate: run([800]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([700]),
            candidate: run([800]),
          },
        ],
      }),
    )
    expect(passed.verdict).toBe('passed')
    expect(passed.noise).toBe(100)
    expect(passed.exceedingPairs).toBe(1)

    // Matches #5726 regression test:
    // controls = [19, 18, 17], pair bases = [20, 20, 20] -> noise = 3.
    // candidate = [24, 23, 24] -> deltas = [4, 3, 4] -> 2 of 3 > 3 -> regressed.
    const regressed = judgeDeviceRun(
      makeInput({
        flow: 'navigation',
        metric: 'late_frame_rate',
        unit: 'percent',
        controls: [run([19]), run([18]), run([17])],
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([20]),
            candidate: run([24]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([20]),
            candidate: run([23]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([20]),
            candidate: run([24]),
          },
        ],
      }),
    )
    expect(regressed.verdict).toBe('regressed')
    expect(regressed.noise).toBe(3)
    expect(regressed.exceedingPairs).toBe(2)
  })

  it('does not treat float rounding equality at the noise boundary as a regression', () => {
    // 10.2 - 10.0 vs 10.4 - 10.2 in IEEE 754 float arithmetic.
    const result = judgeDeviceRun(
      makeInput({
        flow: 'navigation',
        metric: 'late_frame_rate',
        unit: 'percent',
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([10.0]),
            candidate: run([10.2]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([10.2]),
            candidate: run([10.4]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([10.1]),
            candidate: run([10.3]),
          },
        ],
      }),
    )
    expect(result.verdict).toBe('passed')
    expect(result.exceedingPairs).toBe(0)
  })

  it('marks non-alternating pair order as inconclusive', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1000]),
          },
          {
            pair: 2,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1000]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1000]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('order_not_alternated')
    expect(result.missing).toEqual([
      { scope: 'run', field: 'order', reason: 'order_not_alternated' },
    ])
  })

  it('accepts candidate-first alternating order (BA, AB, BA)', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['candidate', 'base'],
            base: run([1000]),
            candidate: run([1000]),
          },
          {
            pair: 2,
            order: ['base', 'candidate'],
            base: run([1005]),
            candidate: run([1005]),
          },
          {
            pair: 3,
            order: ['candidate', 'base'],
            base: run([1002]),
            candidate: run([1002]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('passed')
  })
})

describe('judgeDeviceRun — missing data, interrupted runs and not_run', () => {
  it('marks a null raw sample as inconclusive and never coerces it to zero', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1000, 1010]),
            candidate: run([1000, null]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1005, 1015]),
            candidate: run([1005, 1015]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1002, 1012]),
            candidate: run([1002, 1012]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('missing_samples')
    expect(result.comparisons[0]?.candidateValue).toBeNull()
    expect(result.comparisons[0]?.delta).toBeNull()
    expect(result.comparisons[0]?.exceedsNoise).toBeNull()
    expect(result.pairs[0]?.candidate?.samples).toEqual([1000, null])
    expect(result.missing).toEqual([
      {
        scope: 'pair',
        pair: 1,
        build: 'candidate',
        field: 'samples',
        reason: 'missing_sample',
      },
    ])
  })

  it('marks empty samples as inconclusive and never zero', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([]),
            candidate: run([1000]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1000]),
            candidate: run([1000]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1000]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.noise).toBeNull()
    expect(result.comparisons[0]?.baseValue).toBeNull()
    expect(result.missing).toContainEqual({
      scope: 'pair',
      pair: 1,
      build: 'base',
      field: 'samples',
      reason: 'empty_samples',
    })
  })

  it('never rematches surviving half-pairs across different pairs', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: null,
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: null,
            candidate: run([1000]),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1000]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.noise).toBeNull()
    expect(result.comparisons[0]?.baseValue).toBe(1000)
    expect(result.comparisons[0]?.candidateValue).toBeNull()
    expect(result.comparisons[0]?.delta).toBeNull()
    expect(result.comparisons[1]?.baseValue).toBeNull()
    expect(result.comparisons[1]?.candidateValue).toBe(1000)
    expect(result.comparisons[1]?.delta).toBeNull()
    expect(result.comparisons[2]?.delta).toBe(0)
    expect(result.missing).toEqual([
      {
        scope: 'pair',
        pair: 1,
        build: 'candidate',
        field: 'run',
        reason: 'missing_build_run',
      },
      {
        scope: 'pair',
        pair: 2,
        build: 'base',
        field: 'run',
        reason: 'missing_build_run',
      },
    ])
  })

  it('marks missing temperature as inconclusive and preserves null instead of zero', () => {
    const result = judgeDeviceRun(
      makeInput({
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1000], 41.0),
            candidate: run([1000], null),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1005], 41.5),
            candidate: run([1005], 41.5),
          },
          {
            pair: 3,
            order: ['base', 'candidate'],
            base: run([1002], 41.2),
            candidate: run([1002], 41.2),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('missing_temperature')
    expect(result.pairs[0]?.candidate?.temperatureC).toBeNull()
    expect(result.missing).toEqual([
      {
        scope: 'pair',
        pair: 1,
        build: 'candidate',
        field: 'temperature',
        reason: 'missing_temperature',
      },
    ])
  })

  it('judges runs without temperature when the device cannot give one (#5895)', () => {
    const withoutTemperature = makeInput({
      device: { id: 'tcl', model: 'BeyondTV6', os: 'Android 11 (API 30)' },
      controls: [run([1200], null), run([1210], null), run([1205], null)],
      pairs: makeInput().pairs.map((pair) => ({
        ...pair,
        base: { ...pair.base!, temperatureC: null },
        candidate: { ...pair.candidate!, temperatureC: null },
      })),
    })

    const result = judgeDeviceRun(withoutTemperature, {
      requireTemperature: false,
    })
    expect(result.verdict).toBe('passed')
    expect(result.missing).toEqual([])
    expect(result.pairs[0]?.base?.temperatureC).toBeNull()
    expect(validateDeviceResult(result).ok).toBe(true)

    // The default still requires it, and so does the format on other devices.
    expect(judgeDeviceRun(withoutTemperature).reason).toBe(
      'missing_temperature',
    )
    expect(
      validateDeviceResult({
        ...result,
        device: { ...result.device, id: 'firestick2' },
      }).ok,
    ).toBe(false)
  })

  it('still reports missing samples when no temperature is required (#5895)', () => {
    const [first, ...others] = makeInput().pairs
    const result = judgeDeviceRun(
      makeInput({
        pairs: [{ ...first!, candidate: run([null], null) }, ...others],
      }),
      { requireTemperature: false },
    )
    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('missing_samples')
    expect(result.missing.map((entry) => entry.field)).toEqual(['samples'])
  })

  it('marks missing control runs as inconclusive', () => {
    const result = judgeDeviceRun(
      makeInput({
        controls: [run([1000]), null, run([1005])],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.noise).toBeNull()
    expect(result.missing).toContainEqual({
      scope: 'control',
      pair: 2,
      build: 'base',
      field: 'run',
      reason: 'missing_control_run',
    })
  })

  it('marks an interrupted run as inconclusive even if partial pairs show a loss', () => {
    const result = judgeDeviceRun(
      makeInput({
        status: 'interrupted',
        statusReason: 'human_input_detected',
        pairs: [
          {
            pair: 1,
            order: ['base', 'candidate'],
            base: run([1000]),
            candidate: run([1500]),
          },
          {
            pair: 2,
            order: ['candidate', 'base'],
            base: run([1005]),
            candidate: run([1510]),
          },
        ],
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('human_input_detected')
    expect(result.noise).toBeNull()
    expect(result.comparisons).toHaveLength(2)
    expect(result.comparisons[0]?.delta).toBe(500)
    expect(result.missing).toContainEqual({
      scope: 'run',
      field: 'run',
      reason: 'human_input_detected',
    })
    expect(result.missing).toContainEqual({
      scope: 'pair',
      pair: 3,
      field: 'run',
      reason: 'missing_pair',
    })
  })

  it('marks an interrupted run with all three pairs still as inconclusive', () => {
    const result = judgeDeviceRun(
      makeInput({
        status: 'interrupted',
        statusReason: 'device_disconnected_on_teardown',
      }),
    )

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('device_disconnected_on_teardown')
    expect(result.missing).toContainEqual({
      scope: 'run',
      field: 'run',
      reason: 'device_disconnected_on_teardown',
    })
  })

  it('returns not_run when the run never started', () => {
    const result = judgeDeviceRun(
      makeInput({
        status: 'not_run',
        statusReason: 'preflight_link_too_slow',
        pairs: [],
      }),
    )

    expect(result.verdict).toBe('not_run')
    expect(result.reason).toBe('preflight_link_too_slow')
    expect(result.noise).toBeNull()
    expect(result.comparisons).toEqual([])
    expect(result.exceedingPairs).toBe(0)
    expect(result.missing).toEqual([
      { scope: 'run', field: 'run', reason: 'preflight_link_too_slow' },
    ])
  })

  it('returns not_run when a completed run has zero recorded pairs', () => {
    const result = judgeDeviceRun(
      makeInput({
        status: 'completed',
        pairs: [],
      }),
    )

    expect(result.verdict).toBe('not_run')
    expect(result.reason).toBe('no_pairs_recorded')
    expect(result.missing).toEqual([
      { scope: 'run', field: 'run', reason: 'no_pairs_recorded' },
    ])
  })
})

describe('judgeDeviceRun — noise calibration gate (#5896)', () => {
  const slowdownInput = () =>
    makeInput({
      pairs: [
        {
          pair: 1,
          order: ['base', 'candidate'],
          base: run([1200]),
          candidate: run([1260]),
        },
        {
          pair: 2,
          order: ['candidate', 'base'],
          base: run([1210]),
          candidate: run([1270]),
        },
        {
          pair: 3,
          order: ['base', 'candidate'],
          base: run([1205]),
          candidate: run([1265]),
        },
      ],
    })

  it('refuses to fail/gate on an uncalibrated device while still returning informative measurements', () => {
    const result = judgeDeviceRun(slowdownInput(), {
      calibration: {
        status: 'uncalibrated',
        floors: {},
        note: 'Pending calibration',
      },
    })

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('uncalibrated_device_noise')
    expect(result.gating).toBe(false)
    expect(result.noise).toBe(10)
    expect(result.exceedingPairs).toBe(3)
    expect(result.comparisons.map((item) => item.delta)).toEqual([60, 60, 60])
    expect(result.missing).toEqual([])
  })

  it('refuses to gate a metric whose calibrated floor is missing even if other metrics are calibrated', () => {
    const result = judgeDeviceRun(slowdownInput(), {
      calibration: {
        status: 'calibrated',
        floors: { play_to_picture: 50 },
        calibratedAt: '2026-12-31',
        note: 'Partial calibration',
      },
    })

    expect(result.verdict).toBe('inconclusive')
    expect(result.reason).toBe('uncalibrated_device_noise')
    expect(result.gating).toBe(false)
  })

  it('uses max(runNoise, calibratedFloor) when calibrated so regressions above floor fail and noise below floor passes', () => {
    const withinFloor = judgeDeviceRun(slowdownInput(), {
      calibration: {
        status: 'calibrated',
        floors: { app_start_usable: 80 },
        calibratedAt: '2026-12-31',
        note: 'Measured floor 80 ms',
      },
    })
    expect(withinFloor.verdict).toBe('passed')
    expect(withinFloor.gating).toBe(true)
    expect(withinFloor.noise).toBe(80)
    expect(withinFloor.exceedingPairs).toBe(0)

    const aboveFloor = judgeDeviceRun(slowdownInput(), {
      calibration: {
        status: 'calibrated',
        floors: { app_start_usable: 40 },
        calibratedAt: '2026-12-31',
        note: 'Measured floor 40 ms',
      },
    })
    expect(aboveFloor.verdict).toBe('regressed')
    expect(aboveFloor.gating).toBe(true)
    expect(aboveFloor.noise).toBe(40)
    expect(aboveFloor.exceedingPairs).toBe(3)
  })
})
