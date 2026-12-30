const startupLimitMs = 8_000
const windowMs = 600_000
const waitingLimitMs = 6_000

/** Local aliases identify a particular build and controlled test environment.
 * File identity is private and must come from independent verification. */
export type PlaybackTrial = {
  client: 'finder' | 'stremio-web' | 'stremio-desktop'
  build: number | null
  device: number
  environment: number
  cache: 'cold' | 'warm'
  selection: 'natural' | 'control' | 'manual'
  mode: 'direct' | 'converted' | 'switched'
  verifiedFile: string | null
  positionMs: number
  qualityHeight: number
  boundary:
    | 'intent-to-motion-with-audio'
    | 'command'
    | 'decoded'
    | 'unsupported'
  start: 'started' | 'failed' | 'cancelled' | 'missing'
  startupMs: number | null
  // Consecutive intervals from the first moving picture with audio.
  windows: readonly {
    observedMs: number
    gapMs: number
    waitingMs: number | null
  }[]
  interventions: number | null
  observedHeight: number | null
  cpuPercent: number | null
  peakMemoryMiB: number | null
  temperatureC: number | null
}

function amount(value: number | null) {
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null
}

function count(value: number | null) {
  return Number.isSafeInteger(value) ? amount(value) : null
}

function known<T extends string>(value: T, ...choices: T[]) {
  return choices.find((choice) => choice === value) ?? null
}

function startup(trial: PlaybackTrial) {
  const outcome = known(
    trial.start,
    'started',
    'failed',
    'cancelled',
    'missing',
  )
  const elapsedMs = outcome === 'started' ? amount(trial.startupMs) : null
  const boundary = known(
    trial.boundary,
    'intent-to-motion-with-audio',
    'command',
    'decoded',
    'unsupported',
  )
  if (boundary !== 'intent-to-motion-with-audio') {
    return { outcome, boundary, elapsedMs, verdict: 'unsupported' }
  }
  if (outcome === 'failed')
    return { outcome, boundary, elapsedMs, verdict: 'failed' }
  if (elapsedMs === null)
    return { outcome, boundary, elapsedMs, verdict: 'inconclusive' }
  return {
    outcome,
    boundary,
    elapsedMs,
    verdict: elapsedMs <= startupLimitMs ? 'passed' : 'failed',
  }
}

function observation(trial: PlaybackTrial) {
  const start = startup(trial)
  const windows = trial.windows.map((sample, index) => {
    const observedMs = amount(sample.observedMs)
    const gapMs = amount(sample.gapMs)
    const waitingMs = amount(sample.waitingMs)
    const complete =
      start.outcome === 'started' &&
      start.boundary === 'intent-to-motion-with-audio' &&
      observedMs === windowMs &&
      gapMs === 0 &&
      waitingMs !== null &&
      waitingMs <= windowMs
    return {
      offsetMs: index * windowMs,
      observedMs,
      gapMs,
      waitingMs,
      verdict: complete
        ? waitingMs < waitingLimitMs
          ? 'passed'
          : 'failed'
        : 'inconclusive',
    }
  })
  return {
    client: known(trial.client, 'finder', 'stremio-web', 'stremio-desktop'),
    build: count(trial.build),
    device: count(trial.device),
    environment: count(trial.environment),
    cache: known(trial.cache, 'cold', 'warm'),
    selection: known(trial.selection, 'natural', 'control', 'manual'),
    mode: known(trial.mode, 'direct', 'converted', 'switched'),
    positionMs: amount(trial.positionMs),
    qualityHeight: count(trial.qualityHeight),
    observedHeight: count(trial.observedHeight),
    interventions: count(trial.interventions),
    cpuPercent: amount(trial.cpuPercent),
    peakMemoryMiB: amount(trial.peakMemoryMiB),
    temperatureC: amount(trial.temperatureC),
    start,
    windows,
  }
}

type Observation = ReturnType<typeof observation>

function comparable(first: Observation, second: Observation) {
  if (
    !first.client ||
    !second.client ||
    (first.client === 'finder') === (second.client === 'finder')
  ) {
    return 'clients'
  }
  if (first.build === null || second.build === null) return 'build'
  for (const key of [
    'device',
    'environment',
    'cache',
    'selection',
    'mode',
    'positionMs',
    'qualityHeight',
  ] as const) {
    if (first[key] === null || first[key] !== second[key]) return key
  }
  if (!first.qualityHeight) return 'qualityHeight'
  if (
    first.start.verdict === 'unsupported' ||
    second.start.verdict === 'unsupported'
  )
    return 'boundary'
  if (first.selection === 'natural') return 'natural-play'
  return null
}

function incomplete(run: Observation) {
  if (run.start.outcome !== 'started' || run.start.elapsedMs === null)
    return 'start'
  if (
    !run.windows.length ||
    run.windows.some((sample) => sample.verdict === 'inconclusive')
  )
    return 'coverage'
  if (run.observedHeight !== run.qualityHeight) return 'quality'
  if (run.interventions === null) return 'interventions'
  if (
    run.cpuPercent === null ||
    run.peakMemoryMiB === null ||
    run.temperatureC === null
  )
    return 'resources'
  return null
}

function pair([a, b]: readonly [PlaybackTrial, PlaybackTrial]) {
  const first = observation(a)
  const second = observation(b)
  const sameFile =
    typeof a.verifiedFile === 'string' &&
    !!a.verifiedFile.trim() &&
    a.verifiedFile === b.verifiedFile
  const reason =
    comparable(first, second) ??
    (!sameFile ? 'file' : null) ??
    incomplete(first) ??
    incomplete(second) ??
    (first.windows.length === second.windows.length ? null : 'duration')
  return { first, second, sameFile, reason, comparable: reason === null }
}

/** Each tuple is one planned pair in actual execution order. Never rematch survivors. */
export function pairedPlaybackReport(
  trials: readonly (readonly [PlaybackTrial, PlaybackTrial])[],
) {
  return {
    version: 1,
    clock: 'monotonic-ms',
    origin: 'play-intent',
    windowOrigin: 'motion-with-audio',
    startupLimitMs,
    windowMs,
    waitingExclusiveLimitMs: waitingLimitMs,
    pairs: trials.map(pair),
  }
}
