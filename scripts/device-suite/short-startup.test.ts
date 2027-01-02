import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vite-plus/test'
import { buildStartupRequest, startupReport } from './short-startup.ts'

describe('short Fire Stick comparison', () => {
  it('pins both builds and reuses the common APK blocks without shortening the schedule', () => {
    const shared = Buffer.alloc(4 * 65536, 42)
    const a = Buffer.concat([Buffer.alloc(65536), shared, Buffer.from('A')])
    const b = Buffer.concat([Buffer.alloc(65536, 1), shared, Buffer.from('BB')])
    const request = buildStartupRequest(a, b, 'filmes#6234')
    expect(request.emulation).toBe(false)
    expect(request.minutes).toBe(10)
    expect(request.build.apk_sha256).toBe(
      createHash('sha256').update(b).digest('hex'),
    )
    const steps = request.steps.join(' ')
    expect(steps).toContain(createHash('sha256').update(a).digest('hex'))
    expect(steps).toContain('skip=1 count=4')
    expect(steps).toContain('A B B A A B')
  })
})

const pins = { A: 'a'.repeat(64), B: 'b'.repeat(64) }
const complete = {
  build: { apk_sha256: pins.B },
  files: [{ sha256: pins.A }, { sha256: pins.B }],
  state: 'done',
  device: 'firestick2',
  emulation: false,
  run: { started_at: '2027-01-01T12:00:00Z' },
  closed_at: '2027-01-01T12:10:00Z',
  result: {
    model: 'AFTMM',
    pins,
    not_put_back: [],
    left_running: [],
    pinsVerified: true,
    restored: true,
    spoiled: false,
    exclusions: [],
    samples: [
      { role: 'A', ms: 700 },
      { role: 'B', ms: 800 },
      { role: 'B', ms: 901 },
      { role: 'A', ms: 800 },
      { role: 'A', ms: 750 },
      { role: 'B', ms: 900 },
    ],
  },
}

it('counts claim through close and compares BA by role against the reference spread', () => {
  expect(startupReport(complete)).toMatchObject({
    seconds: 600,
    status: 'fits',
    spreadMs: 100,
    comparison: {
      deltas: [100, 101, 150],
      exceedingPairs: 2,
      regressed: true,
    },
  })
  expect(
    startupReport({ ...complete, closed_at: '2027-01-01T12:10:01Z' }),
  ).toMatchObject({ seconds: 601, status: 'over_budget' })
})

const { samples } = complete.result
it.each([
  { samples: samples.slice(1) },
  { samples: [...samples, samples[0]] },
  { samples: [samples[1], samples[0], ...samples.slice(2)] },
  { samples: [...samples.slice(0, 5), { role: 'B', ms: 0 }] },
  { restored: false },
  { pins: { A: pins.B, B: pins.A } },
  { pins: { ...pins, A: 'c'.repeat(64) } },
  { not_put_back: ['apk'] },
  { left_running: ['relay'] },
  { pinsVerified: false },
  { spoiled: true },
  { exclusions: ['timeout'] },
])('withholds comparisons for incomplete evidence %j', (change) => {
  expect(
    startupReport({
      ...complete,
      result: { ...complete.result, ...change },
    }),
  ).toEqual({ status: 'inconclusive', seconds: 600 })
})

it('does not infer occupancy from a session or an open request', () => {
  expect(startupReport({ ...complete, closed_at: undefined })).toEqual({
    status: 'inconclusive',
    seconds: null,
  })
})
