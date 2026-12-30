import { expect, it } from 'vite-plus/test'
import { browserCadence, cadence, cadenceReport } from './frame-cadence.ts'

function sample(atMs: number, frameId: number) {
  return { atMs, frameId, mediaMs: frameId * 20 }
}

it.each([23.976, 24, 25, 30, 50, 60])(
  'accepts rounded timestamps at %s fps',
  (fps) => {
    const rate = fps === 23.976 ? 24000 / 1001 : fps
    const frames = Array.from({ length: 300 }, (_, frameId) => {
      const atMs = Math.round((1000 * frameId) / rate)
      return { atMs, mediaMs: atMs, frameId }
    })
    const report = cadence({ fps, frames })
    expect(report).toMatchObject({
      verdict: 'passed',
      dropped: 0,
      repeated: 0,
      incidents: [],
    })
    expect(report.intervals.p95).toBe(Math.ceil(1000 / rate))
  },
)

it('counts one freeze across repeated samples and separates lost source ids', () => {
  const frames = [
    sample(0, 0),
    sample(20, 1),
    sample(40, 1),
    sample(80, 1),
    sample(120, 2),
    sample(140, 5),
  ]
  expect(cadence({ fps: 50, frames })).toMatchObject({
    verdict: 'failed',
    repeated: 2,
    dropped: 2,
    incidents: [
      { kind: 'freeze', atMs: 40, durationMs: 80 },
      { kind: 'drop', atMs: 140, frames: 2 },
    ],
  })
})
it('separates uneven presentation from short and long holds', () => {
  const frames = [
    sample(0, 0),
    sample(33, 1),
    sample(103, 2),
    sample(623, 3),
    sample(1144, 4),
  ]
  expect(cadence({ fps: 50, frames }).incidents.map((x) => x.kind)).toEqual([
    'judder',
    'freeze',
    'freeze',
    'stall',
  ])
})
it.each(['pause', 'seek', 'switch'] as const)(
  'excludes %s boundaries from intervals and lost ids',
  (boundary) => {
    const frames = [
      sample(0, 0),
      sample(20, 1),
      { ...sample(900, 80), boundary },
      sample(920, 81),
    ]
    expect(cadence({ fps: 50, frames })).toMatchObject({
      verdict: 'passed',
      dropped: 0,
      intervals: { count: 2, p95: 20 },
    })
  },
)
it('does not infer dropped frames or a freeze across missing observations', () => {
  const frames = [
    sample(0, 0),
    sample(20, 1),
    { ...sample(1000, 50), boundary: 'gap' as const },
    sample(1020, 51),
  ]
  expect(cadence({ fps: 50, frames })).toMatchObject({
    verdict: 'inconclusive',
    dropped: 0,
    unknownMs: 980,
    incidents: [],
  })
})
it('reports a held final frame without assuming playback recovered', () => {
  expect(
    cadence({ fps: 50, frames: [sample(0, 0), sample(90, 0)] }).incidents,
  ).toEqual([{ atMs: 20, kind: 'freeze', durationMs: 70 }])
})
it('rejects nonmonotonic input and flags insufficient observations', () => {
  expect(() =>
    cadence({ fps: 25, frames: [sample(5, 0), sample(3, 1)] }),
  ).toThrow('Invalid frame observation')
  expect(cadence({ fps: 25, frames: [] }).verdict).toBe('inconclusive')
})

it('does not expose extra input fields or accept unknown markers', () => {
  const input = {
    version: 1,
    fps: 50,
    frames: [sample(0, 0), sample(20, 1)],
    label: 'private',
  }
  expect(cadenceReport(JSON.stringify(input))).not.toHaveProperty('label')
  expect(() =>
    cadenceReport(
      JSON.stringify({
        ...input,
        frames: [{ ...sample(1, 1), boundary: 'skip' }],
      }),
    ),
  ).toThrow('Invalid cadence input')
})
it('counts actual loss despite a separate unmeasured segment', () => {
  const frames = [
    sample(0, 0),
    sample(20, 2),
    { ...sample(500, 4), boundary: 'gap' as const },
    sample(520, 5),
  ]
  expect(cadence({ fps: 50, frames })).toMatchObject({
    dropped: 1,
    unknownMs: 480,
    verdict: 'failed',
  })
})

it('keeps raw callback alerts across missing slots and counter disagreement', () => {
  const frames = [0, 1, 2].map((frameId) => ({
    frameId,
    bottomId: frameId,
    atMs: frameId * 120,
    mediaMs: frameId * 40,
  }))
  for (const observed of [
    frames.slice(1),
    frames.map((row) => ({ ...row, bottomId: 0 })),
    frames.map((row) => ({ ...row, mediaMs: 0 })),
  ]) {
    const result = browserCadence(observed, frames)
    expect(result.callback.incidents.length).toBeGreaterThan(0)
    expect(result.content).toBeNull()
    expect(result.calibration).toBe('inconclusive')
  }
})
