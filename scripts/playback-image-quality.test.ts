import { expect, it } from 'vite-plus/test'
import {
  imageQualityReference,
  imageQualityReport,
} from './playback-image-quality.ts'

const stamp = { atMs: 160, mediaMs: 4000, frameId: 96 }
const picture = imageQualityReference()
const input = {
  encoded: { width: 1920, height: 1080 },
  colorSpace: 'srgb',
  frames: [{ ...stamp, picture }],
}

function alter(
  transform: (x: number, y: number, channel: number, value: number) => number,
) {
  const rgb = picture.rgb.map((value, i) =>
    transform(Math.floor(i / 3) % 128, Math.floor(i / 384), i % 3, value),
  )
  return { ...picture, rgb }
}

function failures(changed: typeof picture) {
  const report = imageQualityReport({
    ...input,
    frames: [
      input.frames[0],
      { ...stamp, atMs: 200, frameId: 97, mediaMs: 4040, picture: changed },
    ],
  })
  expect(report).toMatchObject({
    verdict: 'failed',
    coverage: { expected: 2, measured: 2 },
    observations: [
      { ...stamp, reason: 'within-tolerance' },
      { atMs: 200, frameId: 97, mediaMs: 4040, reason: 'outside-tolerance' },
    ],
  })
  return report.observations[1].checks.filter((check) => check.failed)
}

it('keeps encoded size separate from sampled detail and tolerates a small color offset', () => {
  const report = imageQualityReport({
    ...input,
    frames: [{ ...stamp, picture: alter((_x, _y, _c, v) => v + 2) }],
  })
  expect(report).toMatchObject({
    version: 1,
    verdict: 'passed',
    encoded: input.encoded,
  })
  expect(report.observations[0].checks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ metric: 'width', observed: 128 }),
      expect.objectContaining({ metric: 'sharpness', observed: 192 }),
      expect.objectContaining({ metric: 'red', error: 2 }),
    ]),
  )
  expect(JSON.stringify(report)).not.toContain('"rgb"')
})

it('reports a blackout without inventing downstream defects', () => {
  expect(failures(alter(() => 0))).toMatchObject([
    { metric: 'black', observed: 1 },
  ])
})

it('isolates block boundaries from the edge and the swatch', () => {
  const blocks = alter((x, y, _c, v) =>
    x >= 8 && x < 40 && y >= 40 && y < 72
      ? v + 16 * ((Math.floor(x / 8) + Math.floor(y / 8)) % 2)
      : v,
  )
  expect(failures(blocks)).toMatchObject([
    { region: 'gray', metric: 'blocking', observed: 16 },
  ])
})

it('distinguishes gradient quantization from saturated highlights', () => {
  const ramp = alter((x, y, _c, v) =>
    x >= 4 && x < 124 && y >= 8 && y < 24 ? Math.round(v / 16) * 16 : v,
  )
  expect(failures(ramp)).toMatchObject([
    { metric: 'plateaus', observed: expect.closeTo(0.88, 1) },
  ])
  const clipped = alter((x, y, _c, v) =>
    x >= 112 && x < 124 && y >= 8 && y < 24 ? 255 : v,
  )
  expect(failures(clipped)).toMatchObject([
    { metric: 'clipping', observed: 0.1 },
  ])
})

it('measures edge softening and a signed color error at unchanged encoded resolution', () => {
  const blurred = alter((x, y, c, v) => {
    if (y < 40 || y >= 72) return v
    if (x >= 62 && x < 66) return 32 + (x - 61) * 38
    return x >= 88 && x < 120 && c === 2 ? v - 12 : v
  })
  expect(failures(blurred)).toMatchObject([
    { metric: 'sharpness', observed: 40 },
    { region: 'swatch', metric: 'blue', error: -12 },
  ])
})

it('locates a cropped side and detects zoom even with unchanged raster dimensions', () => {
  const cropped = alter(
    (x, y, c) => picture.rgb[3 * (128 * y + Math.min(127, x + 4)) + c],
  )
  expect(failures(cropped)).toMatchObject([
    { region: 'left', metric: 'missingBorder' },
    {
      region: 'horizontal',
      metric: 'markerOffset',
      error: -4,
      unit: 'reference px',
    },
  ])
  const zoom = alter(
    (x, y, c) => picture.rgb[3 * (128 * y + 8 + Math.floor(x * 0.875)) + c],
  )
  expect(failures(zoom)).toContainEqual(
    expect.objectContaining({
      region: 'horizontal',
      metric: 'markerSpan',
      observed: 109,
    }),
  )
  const doubled = {
    ...picture,
    height: 160,
    rgb: Uint8Array.from(
      { length: 128 * 160 * 3 },
      (_, i) => picture.rgb[Math.floor(i / 768) * 384 + (i % 384)],
    ),
  }
  expect(failures(doubled)).toMatchObject([{ metric: 'height', observed: 160 }])
})

it('rejects unsupported color and accounts for missing, corrupt and unordered samples', () => {
  expect(imageQualityReport({ ...input, colorSpace: 'hdr10' })).toMatchObject({
    verdict: 'unsupported',
    coverage: { measured: 0 },
    observations: [],
  })
  expect(imageQualityReport({ ...input, frames: [] }).verdict).toBe(
    'inconclusive',
  )
  const report = imageQualityReport({
    ...input,
    frames: [
      input.frames[0],
      { ...stamp, atMs: 200 },
      { ...stamp, atMs: 240, picture: { ...picture, rgb: new Uint8Array(3) } },
      input.frames[0],
    ],
  })
  expect(report).toMatchObject({
    verdict: 'inconclusive',
    coverage: { measured: 1, expected: 4 },
  })
  expect(report.observations.map((frame) => frame.reason)).toEqual([
    'within-tolerance',
    'missing-picture',
    'invalid-raster',
    'invalid-timeline',
  ])
})
