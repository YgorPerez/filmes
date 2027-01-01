import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder'
import type { Reading } from '../../e2e/vote-gestures'
import {
  builds,
  comparable,
  divergences,
  gestureHistory,
  gestures,
  verifyGesture,
  type Gesture,
} from './gestures'
import { nameOf, voteTurns } from './plan'
import { pairs } from './vote-pairs'

function example(g: Gesture, votes = 1, late = 0): Reading {
  const interval = typeof g.gap === 'number' ? g.gap + late : null
  const starts = (g.gap === null ? [100] : [100, 100 + (interval ?? 0)]).map(
    (at, i) => ({
      at,
      id: g.gap === 'pinch' ? i : 0,
      x: 100 + (g.gap === 'pinch' ? (i ? 12 : -12) : 0),
      y: 200,
      target: true,
    }),
  )
  const after = votes ? 1 : 2
  return {
    ...g,
    interval,
    x: 100,
    y: 200,
    starts,
    ends: starts.map((s) => ({ id: s.id, at: s.at + 50, type: 'touchend' })),
    pointers: [],
    clicks: Array.from({ length: votes }, (_, i) => ({
      at: starts[i]!.at + 50,
      target: true,
    })),
    advanced: votes,
    votes,
    before: 1,
    after,
    peak: after,
    undo: Array.from({ length: votes }, (_, i) => ({
      votes: votes - i - 1,
      advanced: votes - i - 1,
    })),
  }
}

test('outcomes are observations, only document cadence and geometry decide comparability', () => {
  const g = gestures[1]!
  const zero = example(g, 0)
  for (const votes of [0, 1, 2]) {
    const sample = example(g, votes, 30)
    verifyGesture(sample, g)
    expect(comparable(zero, sample)).toBe(true)
  }
  expect(comparable(zero, example(g, 2, 31))).toBe(false)
  expect(comparable(example(g, 1, -16), example(g, 1, 16))).toBe(false)
  expect(comparable(zero, { ...zero, x: 103 })).toBe(false)
  expect(
    comparable(zero, {
      ...zero,
      ends: zero.ends.map((e, i) => ({ ...e, at: i ? 300 : 181 })),
    }),
  ).toBe(false)
  for (const change of [
    { interval: 149 },
    { peak: 1, after: 2 },
    { before: 2 },
    { x: 110 },
    { undo: [{ advanced: 1, votes: 1 }] },
    { starts: [{ ...zero.starts[0], target: false }, zero.starts[1]] },
    { ends: [] },
    { clicks: [-1] },
  ]) {
    expect(() => verifyGesture({ ...zero, ...change }, g)).toThrow(
      'Invalid gesture evidence',
    )
  }
})

test('changed targets and divergent effects stay visible independently of cadence', () => {
  const g = gestures[1]!
  const sample = example(g, 2)
  const mismatch = {
    ...sample,
    advanced: 1,
    clicks: [],
    starts: [sample.starts[0], { ...sample.starts[1], target: false }],
  }
  verifyGesture(mismatch, g)
  expect(comparable(sample, mismatch)).toBe(true)
  expect(divergences(mismatch)).toEqual([
    'advance-vote-mismatch',
    'click-vote-mismatch',
    'second-target-changed',
  ])
  const moved = {
    ...sample,
    clicks: sample.clicks.map((c) => ({ ...c, target: false })),
  }
  verifyGesture(moved, g)
  expect(divergences(moved)).toEqual(['click-target-changed'])
  const history = gestureHistory(
    arm(0) + arm(1).replace('"advanced":0', '"advanced":1'),
  )
  expect(history.arms[1]!.divergences[0]!.flags).toEqual([
    'advance-vote-mismatch',
  ])
})

test('touch cancellation is evidence but cannot supply a hold. Pointer cancellation alone does not end a touch', () => {
  const g = gestures[1]!
  const full = example(g, 2)
  const pointer = {
    ...full,
    pointers: [
      { id: 8, type: 'pointerdown', at: 250 },
      { id: 8, type: 'pointercancel', at: 270 },
    ],
  }
  verifyGesture(pointer, g)
  expect(comparable(full, pointer)).toBe(true)
  const cancelled = {
    ...pointer,
    ends: [full.ends[0], { id: 0, type: 'touchcancel', at: 270 }],
    after: 2,
    peak: 2,
  }
  verifyGesture(cancelled, g)
  expect(comparable(full, cancelled)).toBe(false)
  expect(comparable(cancelled, full)).toBe(false)
  for (const invalid of [
    { ...pointer, ends: full.ends.slice(0, 1) },
    { ...pointer, pointers: pointer.pointers.slice(1) },
    {
      ...pointer,
      pointers: [{ id: 8, type: 'pointerdown', at: 120 }, pointer.pointers[1]],
    },
    { ...pointer, pointers: pointer.pointers.slice(0, 1) },
    { ...pointer, ends: [full.ends[0], pointer.pointers[1]] },
    {
      ...cancelled,
      ends: [full.ends[0], { id: 1, type: 'touchcancel', at: 270 }],
    },
    {
      ...cancelled,
      ends: [full.ends[0], { id: 0, type: 'touchcancel', at: 240 }],
    },
  ])
    expect(() => verifyGesture(invalid, g)).toThrow('Invalid gesture evidence')
})

test('pinch requires one terminal event for each distinct touch, in either end order', () => {
  const g = gestures[3]!
  const full = example(g, 0)
  const cancelled = {
    ...full,
    ends: [{ id: 1, type: 'touchcancel', at: 120 }, full.ends[0]],
  }
  verifyGesture(cancelled, g)
  expect(comparable(cancelled, full)).toBe(false)
  for (const ends of [
    [],
    [full.ends[0]],
    [full.ends[0], full.ends[0]],
    [...full.ends, full.ends[1]],
    [full.ends[0], { id: 1, type: 'touchcancel', at: 99 }],
  ]) {
    expect(() => verifyGesture({ ...full, ends }, g)).toThrow(
      'Invalid gesture evidence',
    )
  }
})

function arm(index: number, identity = 'd'.repeat(64)) {
  const turn = voteTurns().flat()[index]!
  const action = turn.flow === 'vote-auto' ? 'auto' : 'manipulation'
  const build = builds[action]
  const edge = { launch: nameOf(turn), build, attempt: 0 }
  const phone = { name: 'phone', version: 'Chrome' }
  const sample = {
    flow: turn.flow,
    build,
    round: 'slow-' + turn.turn,
    project: 'mobile',
    by: 'touch',
  }
  return [
    phone,
    { name: 'screen', identity },
    { name: 'found', troubles: [] },
    { name: 'begin', ...edge },
    ...gestures.flatMap((g, i) => [
      {
        ...sample,
        name: 'gesture',
        action,
        reading: example(g, 0, index === 1 && i === 1 ? 31 : 0),
      },
      { ...sample, name: 'launch' },
    ]),
    { name: 'done', ...edge, troubles: [] },
    phone,
  ]
    .map((r) => JSON.stringify(r) + '\n')
    .join('')
}

test('AB then BA consumes misses and requires matching cleanup receipts, with no fifth arm', () => {
  const file = join(tempFolder('gestures'), 'evidence')
  const start = (build: string) =>
    pairs(file, builds, 'start', undefined, build, true)
  const next = (build: string) =>
    pairs(file, builds, 'next', undefined, build, true)
  expect(() => start(builds.manipulation)).toThrow(
    'Incomplete or inconsistent vote pair evidence',
  )
  for (const [index, build] of [
    builds.auto,
    builds.manipulation,
    builds.manipulation,
    builds.auto,
  ].entries()) {
    const active = (index ? next(build) : start(build))!
    expect(() => next(build)).toThrow(
      'Incomplete or inconsistent vote pair evidence',
    )
    appendFileSync(file, arm(index))
    const digest = active.finish()
    expect(() => pairs(file, builds, 'clean', 'bad', build, true)).toThrow(
      'Incomplete or inconsistent vote pair evidence',
    )
    expect(() => next(build)).toThrow(
      'Incomplete or inconsistent vote pair evidence',
    )
    pairs(file, builds, 'clean', digest, build, true)
  }
  expect(() => next(builds.auto)).toThrow(
    'Incomplete or inconsistent vote pair evidence',
  )
  const result = gestureHistory(readFileSync(file, 'utf8'))
  expect(result.next).toBeNull()
  expect(result.outcomes).toEqual(['timing-or-position-mismatch', 'complete'])
  expect(result.comparisons[0]!.filter((g) => !g.comparable)).toEqual([
    { ...gestures[1], comparable: false },
  ])
})

test('an explicit cancellation keeps both arms and reports a descriptive result', () => {
  const history = gestureHistory(
    arm(0).replace('"touchend"', '"touchcancel"') + arm(1),
  )
  expect(history.outcomes).toEqual(['touchcancel'])
  expect(history.comparisons[0]?.[0]).toMatchObject({
    comparable: false,
    reason: 'touchcancel',
  })
  expect(history.next).toEqual(voteTurns()[1]![0])
})

test('mixed identities, policy, order, build, missing readings or cleanup stop the series', () => {
  for (const log of [
    'null\n',
    '[]\n',
    arm(0).replace('"starts":[', '"starts":null,"other":['),
    arm(0) + arm(1, 'e'.repeat(64)),
    arm(1),
    arm(0) + arm(0),
    arm(0).replace(builds.auto, builds.manipulation),
    arm(0).replace('"auto"', '"manipulation"'),
    arm(0).replace('gesture', 'launch'),
    arm(0).replace('done', 'failed'),
    arm(0).slice(0, -1),
  ]) {
    expect(() => gestureHistory(log)).toThrow('Invalid gesture evidence')
  }
})
