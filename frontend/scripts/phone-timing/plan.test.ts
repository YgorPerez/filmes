import { appendFileSync } from 'node:fs'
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
