import { expect, it } from 'vite-plus/test'
import { runRegression, type Measurement, type Trial } from './index.ts'

const windowSample = { observedMs: 600_000, gapMs: 0, waitingMs: 100 }
const sample: Measurement = {
  host: 'fixture',
  startupMs: 700,
  windows: [windowSample],
  cpuPercent: 20,
  peakMemoryMiB: 120,
  bandwidthKbps: 900,
  confirmedDefect: false,
}

function exercise(change: (trial: Trial) => Partial<Measurement> | null) {
  return runRegression({
    host: sample.host,
    completeWindows: 1,
    measure(trial) {
      const patch = change(trial)
      return Promise.resolve(patch && { ...sample, ...patch })
    },
  })
}

it('reverses the middle pair and counts strict increases separately per metric', async () => {
  const result = await exercise(({ build, phase, pair }) => {
    if (phase === 'control') return { cpuPercent: 20 - pair }
    if (build === 'base') return {}
    return {
      cpuPercent: pair === 2 ? 23 : 24,
      peakMemoryMiB: pair === 2 ? 140 : 120,
      bandwidthKbps: pair === 1 ? 901 : 900,
    }
  })
  expect(
    result.runs.filter((run) => run.phase === 'plain').map((run) => run.build),
  ).toEqual(['base', 'candidate', 'candidate', 'base', 'base', 'candidate'])
  expect(result).toMatchObject({
    verdict: 'blocked',
    noise: { cpuPercent: 3 },
    regressions: ['cpuPercent'],
    deltas: [{ cpuPercent: 4 }, { cpuPercent: 3 }, { cpuPercent: 4 }],
    intrusive: false,
  })
})

it('does not block within measured noise or on one outlier', async () => {
  const result = await exercise(({ build, phase, pair }) => {
    if (phase === 'control') return { startupMs: 800 }
    if (build === 'base') return {}
    return { startupMs: pair === 1 ? 900 : 800 }
  })
  expect(result).toMatchObject({ verdict: 'passed', noise: { startupMs: 100 } })
})

it('keeps missing or mismatched evidence pending at its original slot', async () => {
  for (const [reason, patch] of [
    ['missing', null],
    ['host', { host: 'other' }],
    ['measurement', { bandwidthKbps: Number.NaN }],
    ['coverage', { windows: [] }],
    ['coverage', { windows: [{ ...windowSample, gapMs: 1 }] }],
    ['coverage', { windows: [{ ...windowSample, observedMs: 599_999 }] }],
  ] as const) {
    const result = await exercise(({ pair, phase, build }) =>
      phase === 'plain' && pair === 2 && build === 'candidate' ? patch : {},
    )
    expect(result).toMatchObject({
      verdict: 'pending',
      gap: { pair: 2, phase: 'plain', build: 'candidate', reason },
    })
  }
})

it('enforces absolute budgets even on a tie and blocks a single confirmed fault', async () => {
  const atLimit = {
    startupMs: 8_000,
    windows: [{ ...windowSample, waitingMs: 5_999 }],
  }
  expect((await exercise(() => atLimit)).verdict).toBe('passed')
  for (const violation of [
    { startupMs: 8_001 },
    { windows: [{ ...windowSample, waitingMs: 6_000 }] },
    { confirmedDefect: true },
  ]) {
    const result = await exercise(({ pair }) => (pair === 3 ? violation : {}))
    expect(result).toMatchObject({ verdict: 'blocked', regressions: [] })
  }
})

it('quantifies capture cost and requires a clean rerun after interference', async () => {
  const capture = {
    startupMs: 9_000,
    cpuPercent: 26,
    peakMemoryMiB: 150,
    bandwidthKbps: 910,
  }
  for (const rerun of [null, {}, { bandwidthKbps: 920 }]) {
    const result = await exercise(({ phase, build }) => {
      if (phase === 'capture') return capture
      return phase === 'rerun' && build === 'candidate' ? rerun : {}
    })
    const cost = {
      startupMs: 8_300,
      cpuPercent: 6,
      peakMemoryMiB: 30,
      bandwidthKbps: 10,
    }
    expect(result).toMatchObject({
      intrusive: true,
      verdict: !rerun
        ? 'pending'
        : 'bandwidthKbps' in rerun
          ? 'blocked'
          : 'passed',
      overhead: Array(3).fill({ base: cost, candidate: cost }),
    })
    expect(result.runs.filter((run) => run.phase === 'rerun')).toHaveLength(
      rerun ? 6 : 1,
    )
  }
})
