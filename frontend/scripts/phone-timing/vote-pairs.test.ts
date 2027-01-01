import {
  appendFileSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder'
import { voteTimes } from '../vote-timing'
import { nameOf, plan, type Turn } from './plan'
import { pairs } from './vote-pairs'

const invalidHistory = 'Incomplete or inconsistent vote pair evidence'
const fresh = () => join(tempFolder('pairs'), 'votes.jsonl')
function record(file: string, turn: Turn, miss = 0, build = 'test') {
  const key = { launch: nameOf(turn), attempt: 0, build }
  const about = { build, flow: turn.flow, round: 'slow-' + turn.turn }
  const rows: object[] = [
    { name: 'phone' },
    { name: 'screen' },
    { name: 'found', troubles: [] },
    { name: 'begin', ...key },
  ]
  for (const position of [1, 2]) {
    const down = (position === 1 ? 500 : 2500) + (miss === position ? 101 : 0)
    const document = voteTimes(
      ['pointerdown', 'pointerup', 'click'].map((type, i) => ({
        type,
        at: down + Math.min(i, 1) * 50,
        capture: down + 50,
      })),
      0,
      position === 1 ? null : 500,
    )
    const edge = (start: number) => ({
      start,
      deadline: start + 50,
      wake: start + 51,
      sent: start + 52,
      ack: start + 80,
      rejected: null,
    })
    const host = { pointReturned: 1, down: edge(2), up: edge(55) }
    const result = { ...about, position, taken: 105, landed: 120 }
    rows.push({
      ...result,
      name: 'vote',
      touch: { tap: position, scale: 1 },
      strayed: 0,
      already: false,
    })
    const check = { ...result, document, host, action: turn.flow.slice(5) }
    if (position === miss) {
      rows.push(
        { ...about, name: 'vote-reload', kept: position },
        {
          ...check,
          name: 'vote-invalid',
          stage: 'result-' + position,
          reason: 'cadence',
          deckVerified: true,
        },
      )
      break
    }
    rows.push({
      ...check,
      name: 'vote-check',
      late: 0,
      age: down,
      interval: document.interval,
      sinceReady: down,
    })
  }
  if (!miss) rows.push({ ...about, name: 'vote-reload', kept: 2 })
  rows.push(
    { ...about, name: 'launch' },
    {
      ...key,
      name: miss ? 'failed' : 'done',
      troubles: [],
      error: miss ? 'Vote check failed' : undefined,
    },
    { name: 'phone' },
  )
  appendFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''))
}

test('eight fixed pairs with cleanup between arms and no replacements', () => {
  const file = fresh()
  const order = []
  for (let i = 0; i < 16; i++) {
    const run = pairs(file, 'test', i ? 'next' : 'start')!
    expect(run.policy).toBeUndefined()
    order.push((run.turn.flow === 'vote-auto' ? 'A' : 'B') + run.turn.turn)
    record(file, run.turn, i === 3 ? 2 : 0)
    const token = run.finish()
    expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
    expect(() => pairs(file, 'test', 'clean', 'wrong')).toThrow(invalidHistory)
    pairs(file, 'test', 'clean', token)
    expect(() => pairs(file, 'test', 'clean', token)).toThrow(invalidHistory)
  }
  expect(order.join(' ')).toBe(
    'A0 B0 B1 A1 B2 A2 A3 B3 B4 A4 A5 B5 A6 B6 B7 A7',
  )
  expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
  const checkpoint = JSON.parse(readFileSync(file + '.pairs', 'utf8'))
  expect(checkpoint).toHaveProperty('arms.3.status', 'invalid')
  expect(checkpoint).toHaveProperty('arms.3.skip', null)
  expect(checkpoint).toHaveProperty('outcomes', [
    'complete',
    'invalid',
    ...Array<string>(6).fill('complete'),
  ])
})

test('cadence on the first arm skips its partner without inventing an event', () => {
  const file = fresh()
  const run = pairs(file, 'test', 'start')!
  record(file, run.turn, 1)
  pairs(file, 'test', 'clean', run.finish())
  expect(readFileSync(file + '.pairs', 'utf8')).toContain(
    '"skip":"vote-manipulation-slow-0"',
  )
  expect(readFileSync(file, 'utf8')).not.toContain('manipulation')
  expect(nameOf(pairs(file, 'test', 'next')!.turn)).toBe(
    'vote-manipulation-slow-1',
  )
  expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
})

test.each([
  ['{"name":"phone"}', 'null'],
  ['"deckVerified":true', '"deckVerified":false'],
  ['"kept":2', '"kept":1'],
  ['"scale":1', '"scale":2'],
  ['"ack":82', '"ack":null'],
  ['"reason":"cadence"', '"reason":"deck"'],
  ['"troubles":[]', '"troubles":["error"]'],
  ['"troubles":[]', '"troubles":""'],
  ['"touch":{', '"touch":null,"unused":{'],
  ['"tap":2', '"tap":1'],
  ['"late":101', '"late":99'],
  ['"attempt":0', '"attempt":1'],
])('mixed or inconsistent failure blocks progress (%s)', (before, after) => {
  const file = fresh()
  const run = pairs(file, 'test', 'start')!
  record(file, run.turn, 2)
  writeFileSync(file, readFileSync(file, 'utf8').replace(before, after))
  expect(() => run.finish()).toThrow(invalidHistory)
  expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
})

test('rejects legacy history, missing markers, stale checkpoints and cross-mode resumes', () => {
  const file = fresh()
  writeFileSync(file, '{"name":"begin"}\n')
  expect(() => pairs(file, 'test', 'start')).toThrow(invalidHistory)
  expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
  const freshFile = fresh()
  const run = pairs(freshFile, 'test', 'start')!
  record(freshFile, run.turn)
  pairs(freshFile, 'test', 'clean', run.finish())
  expect(() =>
    plan(freshFile, { only: 'vote-touch', next: true, rounds: '1' }, 'test'),
  ).toThrow('Use only vote-pairs')
  expect(() => pairs(freshFile, 'other', 'next')).toThrow(invalidHistory)
  appendFileSync(freshFile + '.pairs', ' ')
  expect(() => pairs(freshFile, 'test', 'next')).toThrow(invalidHistory)
  unlinkSync(freshFile + '.' + nameOf(run.turn))
  expect(() => pairs(freshFile, 'test', 'next')).toThrow(invalidHistory)
})

test('a pause after cleanup can continue once, an interrupted reservation cannot', () => {
  const file = fresh()
  const first = pairs(file, 'test', 'start')!
  record(file, first.turn)
  pairs(file, 'test', 'clean', first.finish())
  const second = pairs(file, 'test', 'next')!
  expect(nameOf(second.turn)).toBe('vote-manipulation-slow-0')
  unlinkSync(file + '.' + nameOf(second.turn))
  expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
})

test('even a well-formed prefix with a truncated last record cannot advance', () => {
  const file = fresh()
  const first = pairs(file, 'test', 'start')!
  record(file, first.turn)
  appendFileSync(file, '{')
  expect(() => first.finish()).toThrow(invalidHistory)
  expect(() => pairs(file, 'test', 'next')).toThrow(invalidHistory)
})

const auto = 'a'.repeat(40)
const manipulation = 'b'.repeat(40)
const builds = { auto, manipulation }

test('built pairs pin both revisions before the first tap and resume in AB then BA order', () => {
  const file = fresh()
  for (const candidate of ['', 'abc', auto]) {
    expect(() =>
      pairs(file, { auto, manipulation: candidate }, 'start', undefined, auto),
    ).toThrow(invalidHistory)
  }
  expect(() => pairs(file, builds, 'start', undefined, manipulation)).toThrow(
    invalidHistory,
  )
  const first = pairs(file, builds, 'start', undefined, auto)!
  expect(first.policy).toBe('auto')
  record(file, first.turn, 0, auto)
  const receipt = first.finish()
  expect(() => pairs(file, builds, 'clean', receipt, manipulation)).toThrow(
    invalidHistory,
  )
  pairs(file, builds, 'clean', receipt, auto)
  expect(() => pairs(file, auto, 'next')).toThrow(invalidHistory)
  expect(() => pairs(file, builds, 'next', undefined, auto)).toThrow(
    invalidHistory,
  )
  const other = 'c'.repeat(40)
  expect(() =>
    pairs(file, { auto, manipulation: other }, 'next', undefined, other),
  ).toThrow(invalidHistory)
  for (const turn of [0, 1]) {
    const b = pairs(file, builds, 'next', undefined, manipulation)!
    expect(b.build).toBe(manipulation)
    expect(b.policy).toBe('manipulation')
    expect(nameOf(b.turn)).toBe('vote-manipulation-slow-' + turn)
    record(file, b.turn, turn, manipulation)
    pairs(file, builds, 'clean', b.finish(), manipulation)
  }
  expect(
    nameOf(pairs(file, builds, 'next', undefined, manipulation)!.turn),
  ).toBe('vote-manipulation-slow-2')
})

test.each(['vote', 'vote-check', 'vote-reload', 'launch', 'done'])(
  'mixed build in %s blocks completion and replay',
  (name) => {
    const file = fresh()
    const run = pairs(file, builds, 'start', undefined, auto)!
    record(file, run.turn, 0, auto)
    const log = readFileSync(file, 'utf8')
      .split('\n')
      .map((line) =>
        line.includes('"name":"' + name + '"')
          ? line.replace(auto, manipulation)
          : line,
      )
    writeFileSync(file, log.join('\n'))
    expect(() => run.finish()).toThrow(invalidHistory)
    expect(() => pairs(file, builds, 'next', undefined, auto)).toThrow(
      invalidHistory,
    )
  },
)
