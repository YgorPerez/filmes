// Packed full-range sRGB, top to bottom. Each slot represents one expected observation.
type Picture = { width: number; height: number; rgb: Uint8Array }
type Observation = {
  atMs: number
  mediaMs: number
  frameId: number
  picture?: Picture
}

const width = 128
const height = 80
const sides = ['left', 'right', 'top', 'bottom'] as const

export function imageQualityReference(): Picture {
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let level = 112
      if (y >= 8 && y < 24) level = 2 * x + 1
      if (y >= 40 && y < 72 && x >= 48 && x < 80) level = x < 64 ? 32 : 224
      const color = x >= 88 && x < 120 && y >= 40 && y < 72
      const border = x < 2 || x >= width - 2 || y < 2 || y >= height - 2
      const marker =
        (y >= 28 && y < 36 && (x < 16 || x >= 112)) ||
        (x >= 36 && x < 52 && (y < 8 || y >= 72))
      const gray = border || marker ? 248 : level
      rgb.set(color ? [64, 128, 192] : [gray, gray, gray], (y * width + x) * 3)
    }
  }
  return { width, height, rgb }
}

function measure(
  region: string,
  metric: string,
  unit: string,
  expected: number,
  observed: number,
  tolerance: number,
) {
  const error = observed - expected
  return {
    region,
    metric,
    unit,
    expected,
    observed,
    error,
    tolerance,
    failed: Math.abs(error) > tolerance,
  }
}

function inspect(picture: Picture) {
  const { rgb } = picture
  const checks = [
    measure('frame', 'width', 'px', width, picture.width, 0),
    measure('frame', 'height', 'px', height, picture.height, 0),
  ]
  let black = 0
  for (let i = 0; i < rgb.length; i += 3) {
    if (Math.max(rgb[i], rgb[i + 1], rgb[i + 2]) <= 8) black++
  }
  const blackout = measure(
    'frame',
    'black',
    'fraction',
    0,
    black / (rgb.length / 3),
    0.98,
  )
  checks.push(blackout)
  if (blackout.failed) return checks

  // Sample pixel centers in reference coordinates, retaining the original raster size above.
  function sample(x: number, y: number, channel?: number) {
    const row = Math.floor(((y + 0.5) * picture.height) / height)
    const column = Math.floor(((x + 0.5) * picture.width) / width)
    const index = (row * picture.width + column) * 3
    return channel === undefined
      ? Math.round((rgb[index] + 2 * rgb[index + 1] + rgb[index + 2]) / 4)
      : rgb[index + channel]
  }

  const geometry = alignment(sample)
  checks.push(...geometry)
  // Misregistration would make the patch comparisons meaningless.
  if (!geometry.some((check) => check.failed)) checks.push(...patches(sample))
  return checks
}

type Sample = (x: number, y: number, channel?: number) => number

function alignment(sample: Sample) {
  const checks = []
  for (const side of sides) {
    const vertical = side === 'left' || side === 'right'
    const length = vertical ? height : width
    let missing = 0
    for (let i = 4; i < length - 4; i++) {
      const value = vertical
        ? sample(side === 'left' ? 0 : width - 1, i)
        : sample(i, side === 'top' ? 0 : height - 1)
      if (value < 232) missing++
    }
    checks.push(
      measure(
        side,
        'missingBorder',
        'fraction',
        0,
        missing / (length - 8),
        0.1,
      ),
    )
  }

  // The inner edges of the white markers bound a 96 by 64 rectangle.
  for (const axis of ['horizontal', 'vertical']) {
    const horizontal = axis === 'horizontal'
    const center = horizontal ? 64 : 40
    const marker = (p: number) =>
      (horizontal ? sample(p, 32) : sample(44, p)) >= 232
    let start = center
    let end = center
    while (start > 0 && !marker(start - 1)) start--
    while (end < center * 2 && !marker(end)) end++
    checks.push(
      measure(
        axis,
        'markerOffset',
        'reference px',
        0,
        (start + end) / 2 - center,
        1,
      ),
    )
    checks.push(
      measure(
        axis,
        'markerSpan',
        'reference px',
        horizontal ? 96 : 64,
        end - start,
        1,
      ),
    )
  }
  return checks
}

function patches(sample: Sample) {
  const checks = []
  let flat = 0
  let clipped = 0
  for (let y = 8; y < 24; y++) {
    for (let x = 4; x < 124; x++) {
      const value = sample(x, y)
      if (value === 0 || value === 255) clipped++
      if (x > 4 && value === sample(x - 1, y)) flat++
    }
  }
  checks.push(
    measure('ramp', 'plateaus', 'fraction', 0, flat / (119 * 16), 0.15),
    measure('ramp', 'clipping', 'fraction', 0, clipped / (120 * 16), 0.01),
  )

  let boundary = 0
  let interior = 0
  let sharpness = 0
  const sums = [0, 0, 0]
  for (let y = 40; y < 72; y++) {
    for (let x = 8; x < 40; x++) {
      const value = sample(x, y)
      if (x > 8) {
        const jump = Math.abs(value - sample(x - 1, y))
        if (x % 8 === 0) boundary += jump
        else interior += jump
      }
      if (y > 40) {
        const jump = Math.abs(value - sample(x, y - 1))
        if (y % 8 === 0) boundary += jump
        else interior += jump
      }
    }
    let peak = 0
    for (let x = 49; x < 80; x++)
      peak = Math.max(peak, Math.abs(sample(x, y) - sample(x - 1, y)))
    sharpness += peak
    for (let x = 88; x < 120; x++) {
      for (let c = 0; c < 3; c++) sums[c] += sample(x, y, c)
    }
  }
  checks.push(
    measure(
      'gray',
      'blocking',
      'levels',
      0,
      Math.max(0, boundary / (64 * 3) - interior / (64 * 28)),
      4,
    ),
    measure('edge', 'sharpness', 'levels/px', 192, sharpness / 32, 16),
  )
  for (const [i, channel] of ['red', 'green', 'blue'].entries()) {
    checks.push(
      measure('swatch', channel, 'levels', 64 * (i + 1), sums[i] / 1024, 4),
    )
  }
  return checks
}

function analyze(
  { atMs, mediaMs, frameId, picture }: Observation,
  previous: number,
) {
  const stamp = { atMs, mediaMs, frameId }
  if (
    !Number.isFinite(atMs) ||
    atMs < 0 ||
    atMs <= previous ||
    !Number.isFinite(mediaMs) ||
    mediaMs < 0 ||
    !Number.isSafeInteger(frameId) ||
    frameId < 0
  ) {
    return { reason: 'invalid-timeline', checks: [] }
  }
  if (!picture) return { ...stamp, reason: 'missing-picture', checks: [] }
  const { width: w, height: h, rgb } = picture
  if (
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    !(rgb instanceof Uint8Array) ||
    rgb.length !== w * h * 3
  ) {
    return { ...stamp, reason: 'invalid-raster', checks: [] }
  }
  const checks = inspect(picture)
  return {
    ...stamp,
    reason: checks.some((check) => check.failed)
      ? 'outside-tolerance'
      : 'within-tolerance',
    checks,
  }
}

export function imageQualityReport(input: {
  colorSpace: string
  encoded: { width: number; height: number }
  frames: readonly Observation[]
}) {
  const { encoded, frames } = input
  const supported = input.colorSpace === 'srgb'
  const observations = supported
    ? frames.map((frame, i) => analyze(frame, frames[i - 1]?.atMs ?? -1))
    : []
  const measured = observations.filter(
    (frame) => frame.checks.length > 0,
  ).length
  const coverage = { expected: frames.length, measured }
  let verdict: 'passed' | 'failed' | 'unsupported' | 'inconclusive' = 'passed'
  if (!supported) verdict = 'unsupported'
  else if (observations.some((frame) => frame.reason === 'outside-tolerance'))
    verdict = 'failed'
  else if (!measured || measured < frames.length) verdict = 'inconclusive'
  return {
    version: 1,
    timeOrigin: 'run-start',
    source: 'synthetic-rgb',
    encoded: { width: encoded.width, height: encoded.height },
    verdict,
    reason: supported
      ? frames.length
        ? 'frame-checks'
        : 'no-frames'
      : 'unsupported-color-space',
    coverage,
    observations,
  }
}
