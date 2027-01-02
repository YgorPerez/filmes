// Reproduce with pnpm exec vp test run scripts/playback-motion.test.ts.
// Digital symptoms only. Fit scores measure explained squared error, not
// probabilities or evidence of panel response, scanout or a specific cause.
// Calibrated for synthetic high-contrast motion with up to 8 luma levels
// of noise. Static regions, chroma and contributions below noise are unseen.
//
// Aligned, row-major 8-bit luma planes. Each expected capture has a slot,
// including missed captures. The previous reference belongs to the same shot
// unless the generator marks a cut.
type MotionSample = {
  atMs: number
  mediaMs: number
  frameId: number
  previous: Uint8Array
  current: Uint8Array
  observed?: Uint8Array
  cut?: boolean
}

type MotionRun = {
  width: number
  height: number
  samples: readonly MotionSample[]
}

const noise = 8
const minimumSupport = 8

// A split must explain both halves better than either intact reference.
// Search both orientations with a running prefix of squared errors.
function horizontalSplit(
  rows: number[],
  currentError: number,
  previousError: number,
) {
  let prefix = 0
  let best = Math.min(currentError, previousError)
  let splitRow = 0
  let lastSplitRow = 0
  let previousAbove = false
  for (let y = 1; y < rows.length; y++) {
    prefix += rows[y - 1]
    const above = currentError + prefix
    const below = previousError - prefix
    if (Math.min(above, below) < best) {
      best = Math.min(above, below)
      splitRow = y
      previousAbove = above < below
      lastSplitRow = y
    } else if (splitRow && (previousAbove ? above : below) === best) {
      lastSplitRow = y
    }
  }
  const confidence = 1 - best / Math.min(currentError, previousError)
  if (confidence >= 0.9)
    return { splitRow, lastSplitRow, previousAbove, confidence }
}

function measure(sample: MotionSample, observed: Uint8Array, width: number) {
  const { current, previous } = sample
  const rows = Array<number>(current.length / width).fill(0)
  let currentError = 0
  let previousError = 0
  let support = 0
  let affected = 0
  let energy = 0
  let projection = 0
  let residual = 0
  for (const [i, value] of observed.entries()) {
    const delta = previous[i] - current[i]
    if (Math.abs(delta) < 4 * noise) continue
    support++
    const error = value - current[i]
    const oldError = value - previous[i]
    currentError += error ** 2
    previousError += oldError ** 2
    rows[Math.floor(i / width)] += oldError ** 2 - error ** 2
    if (Math.abs(error) <= noise) continue
    affected++
    energy += delta ** 2
    projection += delta * error
    residual += error ** 2
  }
  return {
    rows,
    currentError,
    previousError,
    support,
    affected,
    energy,
    projection,
    residual,
  }
}

function inconclusive(reason: string) {
  return { verdict: 'inconclusive', reason }
}

function compare(sample: MotionSample, width: number, height: number) {
  const { observed, previous, current } = sample
  if (!observed) return inconclusive('missing-capture')
  if (![width, height].every((size) => Number.isSafeInteger(size) && size > 0))
    return inconclusive('invalid-plane')
  if (
    [observed, previous, current].some(
      (plane) => plane.length !== width * height,
    )
  )
    return inconclusive('invalid-plane')
  if (sample.cut) return inconclusive('shot-change')

  const fit = measure(sample, observed, width)
  if (fit.support < minimumSupport) return inconclusive('insufficient-motion')
  const errorLuma = Math.sqrt(fit.currentError / fit.support)
  if (errorLuma <= noise)
    return { verdict: 'passed', reason: 'within-noise', errorLuma }
  if (fit.previousError <= noise ** 2 * fit.support)
    return inconclusive('duplicate')

  const split = horizontalSplit(fit.rows, fit.currentError, fit.previousError)
  if (split) return { verdict: 'failed', reason: 'split', errorLuma, ...split }

  // Fit observed - current = contribution * (previous - current) on
  // affected pixels. A localized echo leaves other moving edges intact.
  const contribution = fit.projection / fit.energy
  const confidence = (contribution * fit.projection) / fit.residual
  if (
    fit.affected < minimumSupport ||
    confidence < 0.9 ||
    Math.abs(contribution) > 1
  )
    return inconclusive('unmatched-residual')
  const affectedFraction = fit.affected / fit.support
  const reason =
    contribution < 0 ? 'inverse' : affectedFraction >= 0.9 ? 'blend' : 'trail'
  return {
    verdict: 'failed',
    reason,
    errorLuma,
    contribution,
    affectedFraction,
    confidence,
  }
}

export function playbackMotion({ samples, width, height }: MotionRun) {
  let lastAtMs = -1
  const frames = samples.map((sample) => {
    const { atMs, mediaMs, frameId } = sample
    const valid =
      Number.isFinite(atMs) &&
      atMs >= 0 &&
      Number.isFinite(mediaMs) &&
      Number.isSafeInteger(frameId) &&
      frameId >= 0 &&
      atMs > lastAtMs
    if (valid) lastAtMs = atMs
    const result = valid
      ? compare(sample, width, height)
      : inconclusive('invalid-timing')
    return { atMs, mediaMs, frameId, ...result }
  })
  const measured = frames.filter(
    (frame) => frame.verdict !== 'inconclusive',
  ).length
  const failed = frames.some((frame) => frame.verdict === 'failed')
  return {
    version: 1 as const,
    source: 'synthetic-digital',
    timeOrigin: 'run-start',
    expected: frames.length,
    measured,
    verdict: failed
      ? 'failed'
      : measured && measured === frames.length
        ? 'passed'
        : 'inconclusive',
    frames,
  }
}
