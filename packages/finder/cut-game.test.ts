import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  CUT_RULES,
  cutAttempt,
  cutPosition,
  cutStart,
  cutText,
} from './cut-game.ts'

// A full trip of the marker takes the period: at a quarter of it the marker
// is in the middle of the ruler, at half it is at the far end.
void test('The marker crosses the ruler and back once a period', () => {
  const round = cutStart(1000, 0)
  assert.equal(cutPosition(round, 1000), 0)
  assert.equal(cutPosition(round, 1750), 0.5)
  assert.equal(cutPosition(round, 2500), 1)
  assert.equal(cutPosition(round, 3250), 0.5)
  assert.equal(cutPosition(round, 4000), 0)
})

void test('Each hit raises the streak, speeds the marker up and narrows the target', () => {
  const first = cutAttempt(cutStart(0, 0), 750)
  assert.equal(first.hit, true)
  assert.deepEqual(
    [
      first.round.streak,
      first.round.record,
      first.round.periodMs,
      first.round.band,
    ],
    [1, 1, 2550, 0.17],
  )
  // The marker goes on from where it was, at the new speed.
  assert.equal(cutPosition(first.round, 750), 0.5)
  assert.equal(cutPosition(first.round, 750 + 2550 / 2), 0.5)
  assert.equal(cutText(first), 'Acertou! · Sequência 1 · Recorde 1')
})

void test('A miss starts over from the first speed and target, and the record stays', () => {
  let round = cutStart(0, 4)
  let now = 750
  for (let i = 0; i < 2; i++) {
    round = cutAttempt(round, now).round
    now += round.periodMs
  }
  assert.equal(round.streak, 2)
  const miss = cutAttempt(round, now - round.periodMs / 4)
  assert.equal(miss.hit, false)
  assert.deepEqual(
    [
      miss.round.streak,
      miss.round.record,
      miss.round.periodMs,
      miss.round.band,
    ],
    [0, 4, 3000, 0.2],
  )
  assert.equal(cutText(miss), 'Errou! · Sequência 0 · Recorde 4')
})

void test('Speed and target stop at their floors', () => {
  let round = cutStart(0, 0)
  let now = 750
  for (let i = 0; i < 30; i++) {
    const next = cutAttempt(round, now)
    assert.equal(next.hit, true, `hit ${i + 1}`)
    round = next.round
    now += round.periodMs
  }
  assert.equal(round.streak, 30)
  assert.equal(round.record, 30)
  assert.equal(round.periodMs, CUT_RULES.minPeriodMs)
  assert.equal(round.band, CUT_RULES.minBand)
})

const golden = new URL('./cut-game-golden.json', import.meta.url)

/** Taps at fixed times: the Android game plays the same in PlayerLoadingTest. */
function current() {
  const waits = [0, 750, 1275, 1084, 300, 2000, 750, 1000, 1275, 1084, 921]
  let round = cutStart(0, 0)
  let now = 0
  const taps = waits.slice(1).map((wait) => {
    now += wait
    const result = cutAttempt(round, now)
    round = result.round
    return {
      waitMs: wait,
      hit: result.hit,
      streak: round.streak,
      record: round.record,
      periodMs: round.periodMs,
      band: round.band,
      text: cutText(result),
    }
  })
  return {
    about:
      'Acertar o corte as a streak game, from packages/finder/cut-game.ts; the Android CutGame plays the same (PlayerLoadingTest.kt).',
    rules: CUT_RULES,
    taps,
  }
}

void test('Both games keep the same score', () => {
  const now = current()
  if (process.env.UPDATE_GOLDEN)
    writeFileSync(golden, JSON.stringify(now, null, 2) + '\n')
  assert.deepEqual(now, JSON.parse(readFileSync(golden, 'utf8')))
})
