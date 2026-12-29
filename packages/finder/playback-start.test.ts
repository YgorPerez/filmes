import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  castStartOutcome,
  PLAYBACK_MODES,
  START_FAILURES,
  START_SAMPLES,
  START_STAGES,
  START_TRIGGERS,
  startOutcome,
  STEADY_MS,
  type CastStart,
  type CastStartOutcome,
  type StartEvent,
  type StartOutcome,
} from './playback-start.ts'
import { SLOW_START_MS } from './playback-outcome.ts'

// Written by hand from the spec, never by this code: PlaybackStartTest.kt
// holds the app to the same file.
const golden = JSON.parse(
  readFileSync(
    new URL('./playback-start-golden.json', import.meta.url),
    'utf8',
  ),
) as {
  startLimitMs: number
  steadyMs: number
  modes: string[]
  triggers: string[]
  stages: string[]
  failures: string[]
  samples: string[]
  examples: {
    name: string
    events: StartEvent[]
    outcome: Partial<StartOutcome>
  }[]
  cast: {
    name: string
    start: CastStart
    outcome: Partial<CastStartOutcome>
  }[]
}

/** An example's outcome in full. */
const whole = (outcome: Partial<CastStartOutcome>) => ({
  waiting: false,
  cancelled: false,
  retries: 0,
  stages: {},
  ...outcome,
})

void test('the lists and limits are the ones both sides read', () => {
  assert.equal(SLOW_START_MS, golden.startLimitMs)
  assert.equal(STEADY_MS, golden.steadyMs)
  assert.deepEqual([...PLAYBACK_MODES], golden.modes)
  assert.deepEqual([...START_TRIGGERS], golden.triggers)
  assert.deepEqual([...START_STAGES], golden.stages)
  assert.deepEqual([...START_FAILURES], golden.failures)
  assert.deepEqual([...START_SAMPLES], golden.samples)
})

for (const { name, events, outcome } of golden.examples)
  void test(name, () => {
    assert.deepEqual(startOutcome(events), whole(outcome))
  })

for (const { name, start, outcome } of golden.cast)
  void test('Cast: ' + name, () => {
    assert.deepEqual(castStartOutcome(start), whole(outcome))
  })

void test('what happens later never takes a miss back', () => {
  const later: StartEvent[] = [
    { type: 'retry', at: 90_000 },
    { type: 'picture', at: 90_000, moving: true },
    { type: 'sound', at: 90_000, state: 'playing' },
    { type: 'pause', at: 91_000 },
    { type: 'left', at: 92_000 },
    { type: 'seen', at: 120_000 },
  ]
  const missed = golden.examples.filter((e) => e.outcome.verdict === 'missed')
  assert.ok(missed.length > 0)
  for (const { name, events, outcome } of missed) {
    const { verdict, reason } = startOutcome([...events, ...later])
    assert.deepEqual([verdict, reason], ['missed', outcome.reason], name)
  }
})
