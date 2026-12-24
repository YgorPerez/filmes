import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  CUT_HINT_MS,
  CUT_RULES,
  CUT_WORDS,
  cutAttempt,
  cutHintIn,
  cutIdle,
  cutPause,
  cutPosition,
  cutPress,
  cutResume,
  cutStart,
  cutText,
} from './cut-game.ts'
import { LOADING_LINES } from './loading-screen.ts'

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

void test('The game waits for a press, which starts it and is not an attempt', () => {
  const idle = cutIdle(1000, 4)
  assert.equal(idle.round, undefined)
  const started = cutPress(idle, 9000)
  assert.equal(started.last, undefined)
  assert.deepEqual([started.round.streak, started.round.record], [0, 4])
  // The marker leaves from the start of the ruler at that press.
  assert.equal(cutPosition(started.round, 9000), 0)
  // The next press, in the middle of the ruler, is the first attempt.
  const next = cutPress(started, 9750)
  assert.equal(next.last?.hit, true)
  assert.equal(next.round.streak, 1)
})

void test('The hint comes five seconds into the wait, and never once the game started', () => {
  const idle = cutIdle(1000, 0)
  assert.equal(cutHintIn(idle, 1000), 5000)
  assert.equal(cutHintIn(idle, 5999), 1)
  assert.equal(cutHintIn(idle, 6000), 0)
  assert.equal(cutHintIn(idle, 60_000), 0)
  assert.equal(cutHintIn(cutPress(idle, 2000), 60_000), undefined)
})

const golden = new URL('./cut-game-golden.json', import.meta.url)

/** Taps at fixed times: the Android game plays the same in PlayerLoadingTest. */
function current() {
  const waits = [0, 750, 1275, 1084, 300, 2000, 750, 1000, 1275, 1084, 921]
  // The press that starts it comes before the taps, and is not one of them.
  let play = cutPress(cutIdle(0, 0), 0)
  let now = 0
  const taps = waits.slice(1).map((wait) => {
    now += wait
    play = cutPress(play, now)
    const { round } = play
    return {
      waitMs: wait,
      hit: play.last!.hit,
      streak: round.streak,
      record: round.record,
      periodMs: round.periodMs,
      band: round.band,
      text: cutText(play.last!),
    }
  })
  return {
    about:
      'Acertar o corte as a streak game, from packages/finder/cut-game.ts; the Android CutGame plays the same (PlayerLoadingTest.kt).',
    rules: CUT_RULES,
    idle: {
      hintAfterMs: CUT_HINT_MS,
      startScores: cutPress(cutIdle(0, 0), 750).last !== undefined,
      words: CUT_WORDS,
    },
    loadingLines: LOADING_LINES,
    taps,
  }
}

void test('Both games keep the same score', () => {
  const now = current()
  if (process.env.UPDATE_GOLDEN)
    writeFileSync(golden, JSON.stringify(now, null, 2) + '\n')
  assert.deepEqual(now, JSON.parse(readFileSync(golden, 'utf8')))
})

void test('A paused game goes on from where it stopped, with its Sequência (#3466)', () => {
  const playing = cutPress(cutPress(cutIdle(0, 0), 1000), 1750)
  assert.equal(playing.round.streak, 1)
  const paused = cutPause(playing, 2000)
  // A panel opened from another does not start the pause again.
  assert.equal(cutPause(paused, 5000), paused)
  const back = cutResume(paused, 62_000)
  assert.equal(back.round?.streak, 1)
  assert.equal(back.pausedMs, undefined)
  assert.equal(
    cutPosition(back.round!, 62_000),
    cutPosition(playing.round, 2000),
  )
  // Before the first press, the hint waits the rest of its time.
  const idle = cutResume(cutPause(cutIdle(0, 0), 1000), 11_000)
  assert.equal(cutHintIn(idle, 11_000), CUT_HINT_MS - 1000)
})
