export type Trial = {
  pair: number
  build: 'base' | 'candidate'
  phase: 'control' | 'plain' | 'capture' | 'rerun'
}

export type Measurement = {
  host: string
  startupMs: number
  // One entry per consecutive, fully observed 600 s from first motion with audio.
  windows: readonly { observedMs: number; gapMs: number; waitingMs: number }[]
  cpuPercent: number
  peakMemoryMiB: number
  bandwidthKbps: number
  confirmedDefect: boolean
}

type Scenario = {
  host: string
  completeWindows: number
  // Bind one verified clip, journey, cache state and build pair for the session.
  measure: (trial: Trial) => Promise<Measurement | null>
}

const metrics = [
  'startupMs',
  'waitingMs',
  'cpuPercent',
  'peakMemoryMiB',
  'bandwidthKbps',
] as const

type Values = Record<(typeof metrics)[number], number>

function values(sample: Measurement): Values {
  return {
    startupMs: sample.startupMs,
    waitingMs: Math.max(0, ...sample.windows.map((window) => window.waitingMs)),
    cpuPercent: sample.cpuPercent,
    peakMemoryMiB: sample.peakMemoryMiB,
    bandwidthKbps: sample.bandwidthKbps,
  }
}

function gap(scenario: Scenario, sample: Measurement | null) {
  if (!sample) return 'missing'
  if (sample.host !== scenario.host) return 'host'
  if (
    sample.windows.length !== scenario.completeWindows ||
    sample.windows.some(
      (window) =>
        window.observedMs !== 600_000 ||
        window.gapMs !== 0 ||
        !Number.isFinite(window.waitingMs) ||
        window.waitingMs < 0 ||
        window.waitingMs > window.observedMs,
    )
  )
    return 'coverage'
  if (
    typeof sample.confirmedDefect !== 'boolean' ||
    Object.values(values(sample)).some((n) => !Number.isFinite(n) || n < 0)
  )
    return 'measurement'
  return null
}

function difference(after: Values, before: Values): Values {
  const delta = { ...after }
  for (const key of metrics) delta[key] -= before[key]
  return delta
}

function exceedsBudget(sample: Values) {
  return sample.startupMs > 8_000 || sample.waitingMs >= 6_000
}

function compare(
  pairs: readonly { base: Values; candidate: Values }[],
  noise: Values,
) {
  const deltas = pairs.map(({ base, candidate }) => difference(candidate, base))
  const regressions = metrics.filter(
    (key) => deltas.filter((delta) => delta[key] > noise[key]).length >= 2,
  )
  return { deltas, regressions }
}

/** Measure both builds serially. Null marks a missing slot, never a replacement pair. */
export async function runRegression(scenario: Scenario) {
  if (
    !scenario.host.trim() ||
    !Number.isSafeInteger(scenario.completeWindows) ||
    scenario.completeWindows < 0
  )
    throw new RangeError('Invalid regression scenario')

  const runs: (Trial & { values: Values; confirmedDefect: boolean })[] = []
  async function read(trial: Trial) {
    const sample = await scenario.measure({ ...trial })
    const reason = gap(scenario, sample)
    if (!sample || reason) return { ...trial, reason }
    const result = {
      ...trial,
      values: values(sample),
      confirmedDefect: sample.confirmedDefect,
    }
    runs.push(result)
    return result
  }

  const rounds = [1, 2, 3]
  const controls: Values[] = []
  for (const pair of rounds) {
    const control = await read({ pair, build: 'base', phase: 'control' })
    if ('reason' in control) return { verdict: 'pending', gap: control, runs }
    controls.push(control.values)
  }

  async function series(phase: 'plain' | 'capture' | 'rerun') {
    const pairs = []
    for (const pair of rounds) {
      const first = pair === 2 ? 'candidate' : 'base'
      const second = first === 'base' ? 'candidate' : 'base'
      const a = await read({ pair, build: first, phase })
      if ('reason' in a) return { gap: a }
      const b = await read({ pair, build: second, phase })
      if ('reason' in b) return { gap: b }
      const [base, candidate] = first === 'base' ? [a, b] : [b, a]
      pairs.push({
        base: base.values,
        candidate: candidate.values,
        defect: candidate.confirmedDefect,
      })
    }
    return { pairs }
  }

  const plain = await series('plain')
  if (!plain.pairs) return { verdict: 'pending', gap: plain.gap, runs }
  // Conservative envelope of absolute differences between repeat base runs.
  const noise = { ...controls[0] }
  for (const key of metrics) {
    noise[key] = Math.max(
      ...plain.pairs.map(({ base }, i) =>
        Math.abs(base[key] - controls[i][key]),
      ),
    )
  }
  const capture = await series('capture')
  if (!capture.pairs)
    return { verdict: 'pending', gap: capture.gap, runs, noise }
  const overhead = capture.pairs.map((recorded, i) => ({
    base: difference(recorded.base, plain.pairs[i].base),
    candidate: difference(recorded.candidate, plain.pairs[i].candidate),
  }))
  const intrusive = overhead.some(
    ({ base, candidate }, i) =>
      metrics.some(
        (key) =>
          Math.abs(base[key]) > noise[key] ||
          Math.abs(candidate[key]) > noise[key],
      ) ||
      capture.pairs[i].defect !== plain.pairs[i].defect ||
      exceedsBudget(capture.pairs[i].candidate) !==
        exceedsBudget(plain.pairs[i].candidate),
  )
  const evidence = { runs, noise, overhead, intrusive }
  const final = intrusive ? await series('rerun') : plain
  if (!final.pairs) return { ...evidence, verdict: 'pending', gap: final.gap }
  const comparison = compare(final.pairs, noise)
  const clean = [...plain.pairs, ...final.pairs]
  const budget = clean.some(({ candidate }) => exceedsBudget(candidate))
  const defect = clean.some((pair) => pair.defect)
  const blocked = defect || budget || comparison.regressions.length > 0
  return {
    ...evidence,
    ...comparison,
    budget,
    defect,
    verdict: blocked ? 'blocked' : 'passed',
  }
}
