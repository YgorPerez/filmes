import { appendFileSync, writeFileSync } from 'node:fs'
import { tempFolder } from '../../../packages/engine/test/temp-folder'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { nameOf, plan } from './plan'

test('the keeper can pause between taps on separate documents and retry only the unfinished launch', () => {
  const file = join(tempFolder('first-touch'), 'log.jsonl')
  const options = { only: 'first-touch', rounds: '1' }
  const next = () => plan(file, { ...options, next: true })
  const record = (name: string, launch: string) =>
    appendFileSync(file, JSON.stringify({ name, launch }) + '\n')
  const seen: string[] = []
  const finish = () => {
    const { now, attempts } = next()
    expect(attempts).toBe(1)
    expect(now.flat()).toHaveLength(1)
    const launch = nameOf(now[0]![0]!)
    seen.push(launch)
    record('done', launch)
  }
  finish()
  expect(plan(file, options).now.flat().map(nameOf)).toEqual([
    'second-touch-slow-0',
  ])
  const interrupted = next().now
  record('begin', 'second-touch-slow-0')
  record('failed', 'second-touch-slow-0')
  expect(next().now).toEqual(interrupted)
  for (let i = 1; i < 16; i++) finish()
  expect(seen).toEqual(
    Array.from({ length: 8 }, (_, i) =>
      (i % 2 ? ['second', 'first'] : ['first', 'second']).map(
        (order) => order + '-touch-slow-' + i,
      ),
    ).flat(),
  )
  expect(next().now).toEqual([])
})

test('rounds still select complete pairs or the normal rotation', () => {
  const file = ''
  expect(
    plan(file, { rounds: '1', only: 'first-touch' }).now.flat().map(nameOf),
  ).toEqual(['first-touch-slow-0', 'second-touch-slow-0'])
  const ordinary = plan(file, { rounds: '2' })
  expect(ordinary.attempts).toBe(2)
  expect(ordinary.now.map((round) => round.map((one) => one.flow))).toEqual([
    ['settings', 'player', 'profile', 'votes', 'search', 'lists'],
    ['player', 'profile', 'votes', 'search', 'lists', 'settings'],
  ])
  expect(() =>
    plan(file, { rounds: '1', next: true, only: 'profile' }),
  ).toThrow('--only first-touch')
})

test('touch policy alternates fresh first taps and resumes one arm at a time', () => {
  const file = join(tempFolder('touch-policy'), 'log.jsonl')
  const options = { only: 'touch-policy', rounds: '2' }
  expect(plan(file, options).now.flat().map(nameOf)).toEqual([
    'touch-auto-slow-0',
    'touch-manipulation-slow-0',
    'touch-manipulation-slow-1',
    'touch-auto-slow-1',
  ])
  appendFileSync(file, '{"name":"done","launch":"touch-auto-slow-0"}')
  const next = plan(file, { ...options, next: true })
  expect(next.attempts).toBe(1)
  expect(next.now.flat().map(nameOf)).toEqual(['touch-manipulation-slow-0'])
})

test('Play balances both positions and resumes each of 32 fresh documents independently', () => {
  const file = join(tempFolder('play-touch'), 'log.jsonl')
  const next = () => plan(file, { only: 'play-touch', rounds: '1', next: true })
  for (const [turn, order] of [
    'AB',
    'BA',
    'BA',
    'AB',
    'BA',
    'AB',
    'AB',
    'BA',
  ].entries()) {
    for (const arm of order) {
      for (const tap of turn % 2 ? [2, 1] : [1, 2]) {
        const launch = `play-${arm === 'A' ? 'auto' : 'manipulation'}-${tap}-slow-${turn}`
        const step = next()
        expect(step.attempts).toBe(1)
        expect(step.now.flat().map(nameOf)).toEqual([launch])
        for (const name of ['begin', 'failed', 'done']) {
          expect(next()).toEqual(step)
          appendFileSync(file, JSON.stringify({ name, launch }) + '\n')
        }
      }
    }
  }
  expect(next().now).toEqual([])
})

test('Play first requires a policy and a single attempt per renewal', () => {
  const options = { only: 'play-first', rounds: '2', next: true }
  expect(() => plan('', options)).toThrow('--expect-action')
  expect(() => plan('', { ...options, 'expect-action': 'none' })).toThrow(
    '--expect-action',
  )
  expect(() =>
    plan('', { ...options, next: false, 'expect-action': 'auto' }),
  ).toThrow('--next')
  expect(() =>
    plan('', { ...options, only: 'play-touch', 'expect-action': 'auto' }),
  ).toThrow('--only play-first')
  for (const action of ['auto', 'manipulation']) {
    const file = join(tempFolder('play-first'), 'log.jsonl')
    const config = { ...options, 'expect-action': action }
    expect(() => plan(file, config)).toThrow('PHONE_BUILD')
    const next = () => plan(file, config, 'base')
    for (let turn = 0; turn < 8; turn++) {
      const launch = `play-first-slow-${turn}`
      for (const name of ['begin', 'failed', 'done']) {
        const step = next()
        expect(step.attempts).toBe(1)
        expect(step.now.flat().map(nameOf)).toEqual([launch])
        appendFileSync(
          file,
          JSON.stringify({ name, launch, ...step.identity }) + '\n',
        )
      }
    }
    expect(next().now).toEqual([])
    expect(() => plan(file, config, 'other')).toThrow('separate Play log')
  }
})

test('each vote arm is spent at begin, including a failure or lost result', () => {
  const file = join(tempFolder('vote-touch'), 'log.jsonl')
  const options = { only: 'vote-touch', rounds: '2', next: true }
  const next = () => plan(file, options, 'base')
  expect(() => plan(file, options)).toThrow('PHONE_BUILD')
  expect(() => plan(file, { ...options, next: false }, 'base')).toThrow(
    '--next',
  )
  expect(() => plan(file, { ...options, fast: true }, 'base')).toThrow('slow')
  for (const [turn, pair] of 'AB BA BA AB BA AB AB BA'.split(' ').entries()) {
    for (const letter of pair) {
      const step = next()
      const launch =
        'vote-' + (letter === 'A' ? 'auto' : 'manipulation') + '-slow-' + turn
      expect(step.now.flat().map(nameOf)).toEqual([launch])
      expect(step.attempts).toBe(1)
      const record = (name: string) =>
        appendFileSync(
          file,
          JSON.stringify({ name, launch, ...step.identity }) + '\n',
        )
      record('begin')
      if (turn !== 1) record(turn === 0 ? 'failed' : 'done')
    }
  }
  expect(next().now).toEqual([])
  expect(() => plan(file, options, 'other')).toThrow('separate')
  appendFileSync(file, '{"name":"begin"')
  expect(next).toThrow('Incomplete')
})

test('vote logs reject orphaned results and out-of-order or repeated starts', () => {
  const file = join(tempFolder('vote-history'), 'log.jsonl')
  const next = () =>
    plan(file, { only: 'vote-touch', next: true, rounds: '1' }, 'base')
  const begin = { name: 'begin', launch: 'vote-auto-slow-0', build: 'base' }
  for (const rows of [
    [{ ...begin, name: 'done' }],
    [{ ...begin, launch: 'vote-manipulation-slow-0' }],
    [begin, begin],
  ]) {
    writeFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''))
    expect(next).toThrow('ordered vote log')
  }
})
