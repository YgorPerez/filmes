import { expect, it } from 'vite-plus/test'
import {
  pairedPlaybackReport,
  type PlaybackTrial,
} from './paired-playback-report.ts'

const full = { observedMs: 600_000, gapMs: 0, waitingMs: 5_999 }
const finder: PlaybackTrial = {
  client: 'finder',
  build: 1,
  device: 1,
  environment: 2,
  cache: 'cold',
  selection: 'control',
  mode: 'direct',
  verifiedFile: 'private-fixture',
  positionMs: 0,
  qualityHeight: 1080,
  boundary: 'intent-to-motion-with-audio',
  start: 'started',
  startupMs: 8_000,
  windows: [full],
  interventions: 0,
  observedHeight: 1080,
  cpuPercent: 21.5,
  peakMemoryMiB: 410,
  temperatureC: 53,
}
const web: PlaybackTrial = { ...finder, client: 'stremio-web', build: 2 }
const desktop: PlaybackTrial = { ...web, client: 'stremio-desktop', build: 3 }

it('keeps both orders and cache states with independent startup and per-window verdicts', () => {
  const windows = [full, { ...full, waitingMs: 6_000 }]
  const report = pairedPlaybackReport([
    [finder, web],
    [web, finder],
    [
      { ...desktop, cache: 'warm', windows, startupMs: 8_001 },
      { ...finder, cache: 'warm', windows },
    ],
    [
      { ...finder, cache: 'warm' },
      { ...desktop, cache: 'warm' },
    ],
  ])
  expect(
    report.pairs.map(({ first, comparable }) => [
      first.client,
      first.cache,
      comparable,
    ]),
  ).toEqual([
    ['finder', 'cold', true],
    ['stremio-web', 'cold', true],
    ['stremio-desktop', 'warm', true],
    ['finder', 'warm', true],
  ])
  expect(report.pairs[0].first.start.verdict).toBe('passed')
  expect(report.pairs[2].first).toMatchObject({
    start: { verdict: 'failed' },
    windows: [{ verdict: 'passed' }, { offsetMs: 600_000, verdict: 'failed' }],
    interventions: 0,
    observedHeight: 1080,
    cpuPercent: 21.5,
    peakMemoryMiB: 410,
    temperatureC: 53,
  })
})

it('keeps four valid Web observations separate from #5567 Desktop coverage gaps', () => {
  const gaps = [15_738, 254, 8_937, 8_574]
  const report = pairedPlaybackReport(
    gaps.flatMap((gapMs): [PlaybackTrial, PlaybackTrial][] => [
      [finder, web],
      [finder, { ...desktop, windows: [{ ...full, gapMs }] }],
    ]),
  )
  expect(
    report.pairs
      .filter((entry) => entry.comparable)
      .map((entry) => entry.second.client),
  ).toEqual(Array.from({ length: 4 }, () => 'stremio-web'))
  expect(
    report.pairs
      .filter((entry) => !entry.comparable)
      .map((entry) => entry.second.windows[0]),
  ).toMatchObject(gaps.map((gapMs) => ({ gapMs, verdict: 'inconclusive' })))
  expect(report).not.toHaveProperty('winner')
})

it('does not rematch failed, cancelled or unobserved starts', () => {
  const outcomes = ['failed', 'cancelled', 'missing'] as const
  const report = pairedPlaybackReport(
    outcomes.map((start) => [
      web,
      { ...finder, start, startupMs: null, windows: [] },
    ]),
  )
  expect(
    report.pairs.map(({ reason, second }) => [
      reason,
      second.start.outcome,
      second.start.verdict,
    ]),
  ).toEqual([
    ['start', 'failed', 'failed'],
    ['start', 'cancelled', 'inconclusive'],
    ['start', 'missing', 'inconclusive'],
  ])
})

it('isolates natural Play even when the file happens to match, and admits matched manual runs', () => {
  const report = pairedPlaybackReport([
    [
      { ...finder, selection: 'natural' },
      { ...web, selection: 'natural' },
    ],
    [
      { ...finder, selection: 'manual' },
      { ...web, selection: 'manual' },
    ],
  ])
  expect(report.pairs.map((entry) => entry.reason)).toEqual([
    'natural-play',
    null,
  ])
})

const exclusions: [Partial<PlaybackTrial>, string][] = [
  [{ verifiedFile: null }, 'file'],
  [{ verifiedFile: 'another' }, 'file'],
  [{ client: 'finder' }, 'clients'],
  [{ selection: 'manual' }, 'selection'],
  [{ device: 2 }, 'device'],
  [{ environment: 3 }, 'environment'],
  [{ mode: 'converted' }, 'mode'],
  [{ cache: 'warm' }, 'cache'],
  [{ positionMs: 1 }, 'positionMs'],
  [{ qualityHeight: 720 }, 'qualityHeight'],
  [{ observedHeight: 720 }, 'quality'],
  [{ boundary: 'decoded' }, 'boundary'],
  [{ startupMs: -1 }, 'start'],
  [{ windows: [] }, 'coverage'],
  [{ windows: [full, { ...full, observedMs: 599_999 }] }, 'coverage'],
  [{ windows: [{ ...full, waitingMs: null }] }, 'coverage'],
  [{ windows: [full, full] }, 'duration'],
  [{ interventions: null }, 'interventions'],
  [{ cpuPercent: Number.NaN }, 'resources'],
]

it.each(exclusions)(
  'excludes incompatible or incomplete observations %j (%s)',
  (change, reason) => {
    const report = pairedPlaybackReport([[finder, { ...web, ...change }]])
    expect(report.pairs[0]).toMatchObject({ comparable: false, reason })
  },
)

it('publishes only allowlisted evidence without private identifiers or extra fields', () => {
  const input = {
    ...finder,
    url: 'private-url',
    windows: [{ ...full, token: 'private-token' }],
  }
  expect(JSON.stringify(pairedPlaybackReport([[input, web]]))).not.toContain(
    'private',
  )
})
