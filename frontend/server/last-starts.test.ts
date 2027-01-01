import { expect, test } from 'vite-plus/test'
import type { KeptStart } from '@filmes/engine'
import { lastStarts } from './last-starts'

// The last 100 conclusive starts of each mode (#4329), by the examples of the
// ticket.

const start = (more: Partial<KeptStart> = {}): KeptStart => ({
  day: '2026-11-20',
  mode: 'phone',
  sample: 'real',
  verdict: 'passed',
  reason: null,
  startMs: 3000,
  startByMs: null,
  cancelled: false,
  retries: 0,
  stages: {},
  ...more,
})
const many = (count: number, more: Partial<KeptStart> = {}) =>
  Array.from({ length: count }, () => start(more))
const missed = (reason: string, more: Partial<KeptStart> = {}) =>
  start({ verdict: 'missed', reason, startMs: null, ...more })
const paused = start({ verdict: 'inconclusive', reason: 'paused' })

const phone = (starts: readonly KeptStart[]) => lastStarts(starts).real.phone

test('94 passes, 4 misses and 2 inconclusives reach back for two older passes: 96 of 100', () => {
  const report = phone([
    ...many(2, { day: '2026-11-01' }),
    ...many(94),
    ...many(4, { verdict: 'missed', reason: 'stalled' }),
    paused,
    paused,
  ])
  expect(report).toMatchObject({
    conclusive: 100,
    passed: 96,
    partial: false,
    goalMet: true,
    otherMisses: { stalled: 4 },
    inconclusive: { paused: 2 },
    from: '2026-11-01',
    to: '2026-11-20',
  })
})

test('95 of 100 is enough, and 94 is not', () => {
  const misses = (count: number) => many(count, { verdict: 'missed' })
  expect(phone([...misses(5), ...many(95)])).toMatchObject({
    passed: 95,
    goalMet: true,
  })
  expect(phone([...misses(6), ...many(94)])).toMatchObject({
    passed: 94,
    goalMet: false,
  })
})

test('a new start puts the oldest out, and an inconclusive puts out none', () => {
  const full = [missed('slow'), ...many(99)]
  expect(phone(full)).toMatchObject({ passed: 99, otherMisses: { slow: 1 } })
  expect(phone([...full, paused])).toMatchObject({ passed: 99 })
  expect(phone([...full, start()])).toMatchObject({
    passed: 100,
    otherMisses: {},
  })
  // An inconclusive older than the 100 is of no use to them.
  expect(phone([paused, ...many(100)])).toMatchObject({ inconclusive: {} })
})

const lost = start({ verdict: 'inconclusive', reason: 'unmeasured' })

test('the goal is met only if it would be with every start nobody measured as a miss', () => {
  // The stalls of a network that dropped: nobody told the server.
  const dropped = [
    ...many(70),
    ...Array.from({ length: 30 }, () => [lost, start()]).flat(),
  ]
  expect(phone(dropped)).toMatchObject({
    passed: 100,
    unmeasured: 30,
    passedAtWorst: 70,
    goalMet: null,
  })
  expect(phone([...many(95), ...many(5, lost)])).toMatchObject({
    partial: true,
    goalMet: null,
  })
  expect(phone([...many(100), ...many(5, lost)])).toMatchObject({
    passedAtWorst: 95,
    goalMet: true,
  })
  expect(phone([...many(100), ...many(6, lost)])).toMatchObject({
    passedAtWorst: 94,
    goalMet: null,
  })
  // They would take the place of older ones, as any miss does.
  expect(phone([...many(5, missed('slow')), ...many(95), lost])).toMatchObject({
    passed: 95,
    passedAtWorst: 95,
    goalMet: true,
  })
  // Already short of it, whatever they were.
  expect(phone([...many(94), ...many(6, missed('slow')), lost])).toMatchObject({
    goalMet: false,
  })
  // A pause is no miss that nobody saw.
  expect(phone([...many(100), ...many(20, paused)])).toMatchObject({
    unmeasured: 0,
    passedAtWorst: 100,
    goalMet: true,
  })
})

test('only a pass counts as one', () => {
  const undecided = start({ verdict: 'undecided', startMs: null })
  expect(phone([start(), undecided])).toMatchObject({
    conclusive: 1,
    passed: 1,
    unmeasured: 1,
    neverStarted: 0,
  })
})

test('fewer than 100 are partial, and never meet nor miss the goal', () => {
  for (const starts of [many(99), many(99, { verdict: 'missed' })])
    expect(phone(starts)).toMatchObject({
      conclusive: 99,
      partial: true,
      goalMet: null,
    })
})

test('a mode is never helped by another, and one with no start is named', () => {
  const report = lastStarts([
    ...many(100, { mode: 'cast', verdict: 'missed', reason: 'slow' }),
    ...many(100),
    start({ mode: 'tv-browser', verdict: 'inconclusive', reason: 'left' }),
  ])
  expect(report.real.cast).toMatchObject({ passed: 0, goalMet: false })
  expect(report.real.phone).toMatchObject({ passed: 100, goalMet: true })
  expect(report.real['tv-browser']).toMatchObject({
    conclusive: 0,
    partial: true,
    inconclusive: { left: 1 },
  })
  expect(report.withoutStarts).toEqual(['fire-tv', 'android-tv', 'computer'])
  expect(report.real).not.toHaveProperty('computer')
})

test('own copies and test runs are apart, and claim nothing', () => {
  const report = lastStarts([
    missed('slow'),
    ...many(100, { sample: 'own-copy' }),
    ...many(3, { sample: 'controlled', mode: 'cast' }),
  ])
  expect(report.real.phone).toMatchObject({ conclusive: 1, passed: 0 })
  expect(report.ownCopy.phone).toMatchObject({ conclusive: 100, passed: 100 })
  expect(report.ownCopy.phone).not.toHaveProperty('goalMet')
  expect(report.controlled.cast).toMatchObject({ conclusive: 3 })
  // A test run is no coverage of the mode.
  expect(report.withoutStarts).toContain('cast')
})

test('the starts she gave up are apart from the other misses, the late ones too', () => {
  expect(
    phone([
      missed('cancelled', { cancelled: true }),
      missed('slow', { cancelled: true }),
      missed('slow'),
      missed('refused'),
    ]),
  ).toMatchObject({
    missed: 4,
    cancelled: { before8s: 1, after8s: 1 },
    otherMisses: { slow: 1, refused: 1 },
  })
})

test('the medians say of how many starts they are, and how many never began', () => {
  const report = phone([
    start({ startMs: 1000, stages: { list: 300 } }),
    start({ startMs: 9000, verdict: 'missed', reason: 'slow' }),
    start({ startMs: 2000, stages: { list: 700, buffering: 500 } }),
    missed('no-source', { stages: { list: 900 } }),
    // Outside the window: neither time nor stage counts.
    start({ verdict: 'inconclusive', reason: 'paused', startMs: 7000 }),
  ])
  expect(report).toMatchObject({
    start: { count: 3, medianMs: 2000 },
    neverStarted: 1,
    stages: {
      list: { count: 3, medianMs: 700 },
      buffering: { count: 1, medianMs: 500 },
    },
  })
  expect(report).not.toHaveProperty('startAtMost')
})

test('a Cast says the least and the most its starts took', () => {
  const report = lastStarts([
    start({ mode: 'cast', startMs: 4000, startByMs: 4600 }),
    start({ mode: 'cast', startMs: 5000, startByMs: null, verdict: 'missed' }),
  ]).real.cast
  expect(report).toMatchObject({
    start: { count: 2, medianMs: 4000 },
    startAtMost: { count: 1, medianMs: 4600 },
  })
})

test('diagnostics include every outcome once and separate known controls', () => {
  const report = lastStarts([
    start({ stages: { motion: 300, stable: 13_000 }, retries: 2 }),
    missed('media', { stages: { firstByte: 0, wait: 700 }, retries: 1 }),
    missed('cancelled', { cancelled: true, stages: { wait: 200 } }),
    { ...lost, stages: { list: 0, firstByte: 600 } },
    start({ sample: 'cold' }),
    start({ sample: 'warm' }),
    start({ sample: 'resumed' }),
  ])
  expect(report.real.phone?.diagnostics).toEqual({
    starts: 4,
    retried: 2,
    retries: 3,
    spans: { list: { count: 1, medianMs: 0 } },
    elapsed: {
      motion: { count: 1, medianMs: 300 },
      stable: { count: 1, medianMs: 13_000 },
      firstByte: { count: 2, medianMs: 0 },
      wait: { count: 2, medianMs: 200 },
    },
  })
  expect(report.real.phone?.conclusive).toBe(3)
  for (const kind of ['cold', 'warm', 'resumed'] as const)
    expect(report.controls[kind].phone?.conclusive).toBe(1)
})
