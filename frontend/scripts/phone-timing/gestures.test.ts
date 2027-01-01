import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder'
import type { Reading } from '../../e2e/vote-gestures'
import {
  builds,
  comparable,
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
    ends: starts.map((s) => s.at + 50),
    clicks: Array.from({ length: votes }, (_, i) => starts[i]!.at + 50),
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
  expect(comparable(zero, { ...zero, ends: [181, 300] })).toBe(false)
  for (const change of [
    { interval: 149 },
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

test('mixed identities, policy, order, build, missing readings or cleanup stop the series', () => {
  for (const log of [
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
