import { expect, it } from 'vite-plus/test'
import { playbackMotion } from './playback-motion.ts'

const width = 32
const height = 20
function bar(left: number) {
  return Uint8Array.from({ length: width * height }, (_, index) => {
    const x = index % width
    return x >= left && x < left + 10 ? 189 : 61
  })
}
const previous = bar(4)
const current = bar(10)
const slot = { atMs: 120, mediaMs: 5040, frameId: 126, current, previous }
const run = (observed: Uint8Array) =>
  playbackMotion({ width, height, samples: [{ ...slot, observed }] })

it('passes clean and block-quantized motion without exporting pixels', () => {
  const compressed = current.map(
    (value, i) =>
      Math.round(value / 16) * 16 + (Math.floor(i / 8) % 2 ? 2 : -2),
  )
  for (const plane of [current, compressed]) {
    const report = run(plane)
    expect(report).toMatchObject({
      version: 1,
      timeOrigin: 'run-start',
      source: 'synthetic-digital',
      expected: 1,
      measured: 1,
      verdict: 'passed',
    })
    expect(Object.keys(report.frames[0]).sort()).toEqual([
      'atMs',
      'errorLuma',
      'frameId',
      'mediaMs',
      'reason',
      'verdict',
    ])
  }
})

it('locates the first row of the other reference in either orientation', () => {
  for (const previousAbove of [true, false]) {
    const observed = current.map((value, i) =>
      i < width * 7 === previousAbove ? previous[i] : value,
    )
    expect(run(observed).frames[0]).toMatchObject({
      atMs: 120,
      mediaMs: 5040,
      frameId: 126,
      verdict: 'failed',
      reason: 'split',
      splitRow: 7,
      previousAbove,
      confidence: 1,
    })
  }
})

it.each([
  ['blend', 0.35, 1],
  ['trail', 0.25, 0.5],
  ['inverse', -0.2, 0.5],
] as const)(
  'estimates signed %s under quantization noise',
  (reason, fraction, affectedFraction) => {
    const observed = current.map((value, i) => {
      const weight = reason === 'blend' || previous[i] > value ? fraction : 0
      return (
        Math.round(value + weight * (previous[i] - value)) + (i % 2 ? 2 : -2)
      )
    })
    const report = run(observed)
    const frame = report.frames[0]
    expect('confidence' in frame && frame.confidence).toBeGreaterThan(0.99)
    expect('errorLuma' in frame && frame.errorLuma).toBeGreaterThan(8)
    expect(report).toMatchObject({
      verdict: 'failed',
      measured: 1,
      frames: [
        {
          atMs: 120,
          mediaMs: 5040,
          frameId: 126,
          reason,
          affectedFraction,
          contribution: expect.closeTo(fraction, 2),
        },
      ],
    })
  },
)

it('keeps cuts, repeats, gaps and unidentifiable damage out of measured coverage', () => {
  const samples = [
    { observed: current },
    { observed: bar(20), cut: true },
    { observed: previous },
    { previous: current, observed: current },
    {},
    { observed: current.slice(1) },
    { observed: current.map(() => 0) },
  ].map((item, i) => ({
    ...slot,
    ...item,
    frameId: i,
    atMs: i * 40,
    mediaMs: 5000 + i * 40,
  }))
  const report = playbackMotion({ width, height, samples })
  expect(report).toMatchObject({
    expected: 7,
    measured: 1,
    verdict: 'inconclusive',
  })
  expect(report.frames.map((frame) => frame.reason)).toEqual([
    'within-noise',
    'shot-change',
    'duplicate',
    'insufficient-motion',
    'missing-capture',
    'invalid-plane',
    'unmatched-residual',
  ])
})

it('requires timed evidence and preserves a measured failure across an interruption', () => {
  expect(playbackMotion({ width, height, samples: [] }).verdict).toBe(
    'inconclusive',
  )
  const observed = current.map((value, i) => (value + previous[i]) / 2)
  const report = playbackMotion({
    width,
    height,
    samples: [
      { ...slot, observed },
      { ...slot, observed: current },
      { ...slot, atMs: 200 },
    ],
  })
  expect(report).toMatchObject({
    verdict: 'failed',
    measured: 1,
    expected: 3,
    frames: [
      { reason: 'blend' },
      { reason: 'invalid-timing' },
      { reason: 'missing-capture' },
    ],
  })
})

it('bounds the split when unchanged rows hide the exact boundary', () => {
  const old = previous.slice()
  old.set(current.subarray(width * 5, width * 10), width * 5)
  const observed = current.map((value, i) => (i < width * 7 ? old[i] : value))
  const report = playbackMotion({
    width,
    height,
    samples: [{ ...slot, previous: old, observed }],
  })
  expect(report.frames[0]).toMatchObject({
    reason: 'split',
    splitRow: 5,
    lastSplitRow: 10,
    confidence: 1,
  })
})
