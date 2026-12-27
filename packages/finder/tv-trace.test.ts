import assert from 'node:assert/strict'
import test from 'node:test'
import { tracePlan } from './tv-trace.ts'

void test('the trace route paces taps slow, quick and rapid on the same row', () => {
  const lines = tracePlan().split('\n')
  const trials = lines.filter((line) => line.startsWith('mark trial '))
  const kinds = trials.map((trial) => trial.split(' ').slice(3, 5).join(' '))
  // Startup, the first arrow and back on the first row, down to the second.
  assert.deepEqual(kinds.slice(0, 4), [
    'startup select',
    'first right',
    'tap left',
    'vertical down',
  ])
  // Then 1.5 s apart, 0.3 s apart and 0.15 s apart, four each way.
  const paces = ['slow', 'quick', 'rapid']
  for (const [at, pace] of paces.entries())
    assert.deepEqual(kinds.slice(4 + at * 8, 12 + at * 8), [
      ...Array<string>(4).fill(`${pace} right`),
      ...Array<string>(4).fill(`${pace} left`),
    ])
  assert.equal(trials.length, 4 + 24)
  // From one key down to the next of a quick run: 300 ms, a press of 45 ms.
  const quick = lines.indexOf(trials[13]!)
  assert.deepEqual(lines.slice(quick - 3, quick), [
    'wait 45',
    'up 22',
    'wait 255',
  ])
  const rapid = lines.indexOf(trials[21]!)
  assert.deepEqual(lines.slice(rapid - 3, rapid), [
    'wait 45',
    'up 22',
    'wait 105',
  ])
  // A slow tap waits out the rest work: 1.5 s to the next key.
  const slow = lines.indexOf(trials[5]!)
  assert.deepEqual(lines.slice(slow - 3, slow), [
    'wait 45',
    'up 22',
    'wait 1455',
  ])
  // The clocks are read at both ends, to place the keys in the trace.
  assert.equal(lines[0], 'clock')
  assert.equal(lines.filter(Boolean).at(-1), 'clock')
})
