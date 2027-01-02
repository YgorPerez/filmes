// One observation per presentation or sampled hold. IDs are consecutive
// source indices. A pause/seek/switch marks the first frame after the action.
// Observers must mark gaps explicitly: elapsed time alone cannot prove a hold.
type Frame = {
  atMs: number
  mediaMs: number
  frameId: number
  boundary?: 'pause' | 'seek' | 'switch' | 'gap'
}
type Incident =
  | { atMs: number; kind: 'freeze' | 'stall' | 'judder'; durationMs: number }
  | { atMs: number; kind: 'drop'; frames: number }

function intervals(values: number[]) {
  values.sort((a, b) => a - b)
  const percentile = (p: number) =>
    values[Math.ceil(p * values.length) - 1] ?? null
  return {
    count: values.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
  }
}

function check(frame: Frame, previous?: Frame) {
  if (
    !Number.isFinite(frame.atMs) ||
    frame.atMs < 0 ||
    !Number.isFinite(frame.mediaMs) ||
    !Number.isSafeInteger(frame.frameId) ||
    frame.frameId < 0 ||
    (previous && frame.atMs <= previous.atMs)
  )
    throw new Error('Invalid frame observation')
  if (
    previous &&
    !frame.boundary &&
    (previous.frameId > frame.frameId || previous.mediaMs > frame.mediaMs)
  )
    throw new Error('Missing playback boundary')
}

function timing(
  start: number,
  end: number,
  period: number,
  completed: boolean,
): Incident[] {
  // Measure excess hold beyond one expected frame. Half a frame of
  // deviation flags uneven delivery without counting timestamp rounding.
  const delta = Math.round((end - start - period) * 1000) / 1000
  if (delta >= 50)
    return [
      {
        atMs: start + period,
        kind: delta > 500 ? 'stall' : 'freeze',
        durationMs: delta,
      },
    ]
  if (completed && Math.abs(delta) > period / 2)
    return [{ atMs: end, kind: 'judder', durationMs: Math.abs(delta) }]
  return []
}

export function cadence({
  fps,
  frames,
}: {
  fps: number
  frames: readonly Frame[]
}) {
  if (!Number.isFinite(fps) || fps <= 0) throw new Error('Invalid frame rate')
  const period = fps === 23.976 ? 1001 / 24 : 1000 / fps
  const delays: number[] = []
  const incidents: Incident[] = []
  let repeated = 0,
    dropped = 0,
    unknownMs = 0
  let current: Frame | undefined
  for (const [index, frame] of frames.entries()) {
    const previous = frames[index - 1]
    check(frame, previous)
    if (!current || frame.boundary) {
      if (current)
        incidents.push(...timing(current.atMs, previous.atMs, period, false))
      if (previous && frame.boundary === 'gap')
        unknownMs += frame.atMs - previous.atMs
      current = frame
      continue
    }
    if (frame.frameId === current.frameId) {
      repeated++
      continue
    }
    delays.push(frame.atMs - current.atMs)
    incidents.push(...timing(current.atMs, frame.atMs, period, true))
    const skipped = frame.frameId - current.frameId - 1
    if (skipped) {
      dropped += skipped
      incidents.push({ kind: 'drop', atMs: frame.atMs, frames: skipped })
    }
    current = frame
  }
  if (current)
    incidents.push(
      ...timing(current.atMs, frames[frames.length - 1].atMs, period, false),
    )
  const verdict = incidents.length
    ? 'failed'
    : unknownMs || !delays.length
      ? 'inconclusive'
      : 'passed'
  return {
    version: 1,
    fps,
    verdict,
    unknownMs,
    repeated,
    dropped,
    intervals: intervals(delays),
    incidents,
  }
}
function isFrame(value: unknown): value is Frame {
  if (typeof value !== 'object' || value === null) return false
  return (
    'atMs' in value &&
    typeof value.atMs === 'number' &&
    'mediaMs' in value &&
    typeof value.mediaMs === 'number' &&
    'frameId' in value &&
    typeof value.frameId === 'number' &&
    (!('boundary' in value) ||
      value.boundary === 'gap' ||
      value.boundary === 'pause' ||
      value.boundary === 'seek' ||
      value.boundary === 'switch')
  )
}

export function cadenceReport(json: string) {
  const data: unknown = JSON.parse(json)
  if (
    !data ||
    typeof data !== 'object' ||
    !('version' in data) ||
    data.version !== 1 ||
    !('fps' in data) ||
    typeof data.fps !== 'number' ||
    !('frames' in data) ||
    !Array.isArray(data.frames) ||
    !data.frames.every(isFrame)
  )
    throw new Error('Invalid cadence input')
  return cadence({ fps: data.fps, frames: data.frames })
}

if (import.meta.main) {
  const { readFileSync } = await import('node:fs')
  try {
    const report = cadenceReport(readFileSync(0, 'utf8'))
    console.log(JSON.stringify(report))
    if (report.verdict !== 'passed') process.exitCode = 1
  } catch (error) {
    console.error(
      'Invalid cadence trace',
      error instanceof Error ? error.name : 'unknown',
    )
    process.exitCode = 2
  }
}

// The callback clock includes scheduling delays. Only advancing media slots
// with independently readable counters establish repeated picture content.
export function browserCadence(
  frames: readonly (Frame & { bottomId: number })[],
  expected: readonly { frameId: number; mediaMs: number }[],
) {
  const toleranceMs = 10
  const fps = 25
  const complete =
    frames.length === expected.length &&
    frames.length > 1 &&
    frames.every(
      (frame, i) =>
        Math.abs(frame.mediaMs - expected[i].mediaMs) <= toleranceMs &&
        frame.frameId === frame.bottomId &&
        Number.isSafeInteger(frame.frameId) &&
        frame.frameId >= 0 &&
        (!i ||
          (frame.mediaMs > frames[i - 1].mediaMs &&
            frame.frameId >= frames[i - 1].frameId)),
    )
  const callback = cadence({
    fps,
    frames: frames.map(({ atMs }, frameId) => ({
      atMs,
      mediaMs: atMs,
      frameId,
    })),
  })
  const content = complete
    ? cadence({
        fps,
        frames: frames.map(({ frameId, mediaMs }) => ({
          frameId,
          mediaMs,
          atMs: mediaMs,
        })),
      })
    : null
  const matchesSource =
    complete &&
    frames.every((frame, i) => frame.frameId === expected[i].frameId)
  return {
    toleranceMs,
    callback,
    content,
    coverage: complete ? 'complete' : 'inconclusive',
    calibration: !complete
      ? 'inconclusive'
      : matchesSource
        ? 'passed'
        : 'failed',
  }
}
