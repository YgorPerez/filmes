import assert from 'node:assert/strict'
import test from 'node:test'
import type { Stutter } from './failure-report'
import { stutterWatch } from './stutter-watch.ts'

/** A file looked at twice a second, and what was told of it. */
function film() {
  const told: [code: string, stutter: Stutter][] = []
  const asked: number[] = []
  let now = 0
  let at = 0
  let shown = 0
  let dropped = 0
  const watch = stutterWatch((code) => {
    asked.push(now)
    return (stutter) => told.push([code, stutter])
  })
  const look = (waiting: boolean, playing: boolean, seen = true) =>
    watch.look(now, {
      at,
      waiting,
      playing,
      ...(seen && { frames: { shown, dropped } }),
    })
  return {
    told,
    asked,
    end: watch.end,
    stalled: watch.stalled,
    /** It plays, with this many frames drawn and lost at each look. */
    plays(seconds: number, drew = 12, lost = 0, seen = true) {
      for (let i = 0; i < seconds * 2; i++) {
        now += 500
        at += 500
        shown += drew
        dropped += lost
        look(false, true, seen)
      }
    },
    waits(seconds: number) {
      for (let i = 0; i < seconds * 2; i++) {
        now += 500
        look(true, false)
      }
    },
    jumps(to: number) {
      at = to
    },
  }
}

void test('a film that stops to load and goes on says how often and for how long', () => {
  const f = film()
  f.waits(4)
  f.plays(10)
  f.waits(3)
  f.plays(10)
  f.waits(1)
  f.plays(5)
  assert.equal(f.told.length, 0)
  f.end()
  assert.equal(f.told.length, 1)
  const [code, stutter] = f.told[0]!
  assert.equal(code, 'media_paused')
  assert.partialDeepStrictEqual(stutter, {
    times: 2,
    total: 4000,
    longest: 3000,
  })
  // It is told as it was when it began, not as she leaves.
  assert.deepEqual(f.asked, [15_000])
})

void test('a stop the player acts on is told as a stall, and not here too', () => {
  const alone = film()
  alone.plays(10)
  alone.waits(15)
  alone.stalled()
  alone.waits(10)
  alone.plays(10)
  alone.end()
  assert.deepEqual(alone.told, [])

  const after = film()
  after.plays(10)
  after.waits(2)
  after.plays(10)
  after.waits(15)
  after.stalled()
  after.end()
  assert.partialDeepStrictEqual(after.told[0]![1], {
    times: 1,
    total: 2000,
    longest: 2000,
  })
})

void test('the opening, a jump and a film that plays well say nothing', () => {
  const f = film()
  f.waits(20)
  f.plays(30)
  f.jumps(600_000)
  f.waits(20)
  f.plays(30)
  // Out of sight, or faster: its frames are not judged.
  f.plays(30, 0, 0, false)
  f.plays(30)
  f.end()
  assert.deepEqual(f.told, [])
})

void test('a picture that loses its frames, or stands still while the film plays, is a stutter', () => {
  for (const [drew, lost] of [
    [1, 11],
    [8, 4],
    [0, 0],
  ] as const) {
    const f = film()
    f.plays(10)
    f.plays(8, drew, lost)
    f.plays(10)
    f.end()
    assert.equal(f.told.length, 1)
    const [code, stutter] = f.told[0]!
    assert.equal(code, 'picture_stutter')
    assert.partialDeepStrictEqual(stutter, {
      times: 1,
      total: 8000,
      longest: 8000,
      dropped: lost * 16,
    })
  }
})

void test('a hiccup is not told, and another decoder starts its count again', () => {
  const f = film()
  f.plays(10)
  f.plays(1, 0)
  f.plays(10)
  f.plays(0.5, -240)
  f.plays(10)
  f.end()
  assert.deepEqual(f.told, [])
})

void test('she who stays has it told five minutes later, once', () => {
  const f = film()
  f.plays(400, 1, 11)
  assert.equal(f.told.length, 1)
  f.plays(400, 1, 11)
  f.end()
  assert.equal(f.told.length, 1)
})
