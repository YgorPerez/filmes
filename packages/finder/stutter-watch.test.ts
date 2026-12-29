import assert from 'node:assert/strict'
import test from 'node:test'
import type { Stutter } from './failure-report'
import { stutterWatch } from './stutter-watch.ts'

/** A file looked at twice a second, and what was told of it. */
function film(changed = false) {
  const told: [code: string, stutter: Stutter][] = []
  const asked: number[] = []
  let now = 0
  let at = 0
  let shown = 0
  let dropped = 0
  let held = 0
  /** Since the last look, which comes twice a second whatever happens. */
  let sinceLook = 0
  const watch = stutterWatch((code) => {
    asked.push(now)
    return (stutter) => told.push([code, stutter])
  }, changed)
  const look = (waiting: boolean, playing: boolean, seen = true) =>
    watch.look(now, {
      at,
      held,
      waiting,
      playing,
      ...(seen && { frames: { shown, dropped } }),
    })
  /** The player says it stopped, or went on, as it happens. */
  const turns = (waiting: boolean) =>
    watch.turn(now, { at, held, waiting, playing: !waiting })
  /** `ms` go by, with `pace` seconds of film arriving in each. */
  function goes(ms: number, waiting: boolean, pace: number) {
    turns(waiting)
    for (let left = ms; left > 0;) {
      const step = Math.min(left, 500 - sinceLook)
      now += step
      left -= step
      if (!waiting) at += step
      held = Math.max(0, held + step * (waiting ? pace : pace - 1))
      if (!waiting) shown += (step * 24) / 1000
      sinceLook = (sinceLook + step) % 500
      if (sinceLook === 0) look(waiting, !waiting)
    }
  }
  return {
    told,
    asked,
    end: () => watch.end(now),
    stalled: watch.stalled,
    goes: (ms: number, pace = 1) => goes(ms, false, pace),
    stops: (ms: number, pace = 1) => goes(ms, true, pace),
    holds(ms: number) {
      held = ms
    },
    leaps(to: number, after?: 'change', itself?: boolean) {
      at = to
      held = 0
      watch.jumped(now, at, after, itself)
    },
    /** It plays, with this many frames drawn and lost at each look. */
    plays(seconds: number, drew = 12, lost = 0, seen = true) {
      turns(false)
      for (let i = 0; i < seconds * 2; i++) {
        now += 500
        at += 500
        shown += drew
        dropped += lost
        look(false, true, seen)
      }
    },
    waits(seconds: number) {
      turns(true)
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

void test('a stop counts for as long as it was, wherever the looks fell', () => {
  for (const [before, stop] of [
    [3000, 520],
    [3240, 520],
    [3490, 700],
    [3010, 980],
  ] as const) {
    const f = film()
    f.goes(before)
    f.stops(stop)
    f.goes(2000)
    f.end()
    assert.deepEqual(f.told, [])
    // Two more make it worth telling: the sum is theirs, not the looks'.
    f.stops(300)
    f.goes(1700)
    f.stops(1210)
    f.goes(5000)
    f.end()
    assert.partialDeepStrictEqual(f.told[0]![1], {
      times: 3,
      total: stop + 300 + 1210,
      longest: 1210,
    })
  }
})

void test('she who leaves in the middle of a stop has it told whole', () => {
  const f = film()
  f.goes(4000)
  f.stops(1730)
  f.end()
  assert.partialDeepStrictEqual(f.told[0]![1], { times: 1, total: 1730 })
})

void test('a pause says when it first stopped, what was held and how fast the file came', () => {
  const f = film()
  f.stops(2000)
  f.holds(1000)
  // It comes at 0.6 of its speed: the second it held is gone in 2.5 s.
  f.goes(2500, 0.6)
  f.stops(2100, 0.9)
  f.goes(20_000, 2)
  f.stops(400)
  f.goes(1000)
  f.end()
  assert.partialDeepStrictEqual(f.told[0]![1], {
    times: 2,
    total: 2500,
    first: 2500,
    after: 'start',
    heldStart: 1000,
    heldStop: 0,
    pace: 60,
  })
})

void test('the pace is of the last ten seconds, and a film that is held stops for another reason', () => {
  const f = film()
  f.holds(20_000)
  f.goes(60_000, 1)
  f.goes(10_000, 0.5)
  f.stops(1500)
  f.goes(1000)
  f.end()
  assert.partialDeepStrictEqual(f.told[0]![1], {
    first: 70_000,
    heldStart: 20_000,
    heldStop: 15_000,
    pace: 50,
  })
})

void test('a pause says what the first stop followed', () => {
  const after = (f: ReturnType<typeof film>) => {
    f.stops(1200)
    f.goes(1000)
    f.end()
    return f.told[0]![1].after
  }
  const started = film()
  started.goes(3000)
  assert.equal(after(started), 'start')

  const another = film(true)
  another.goes(3000)
  assert.equal(after(another), 'change')

  const jumped = film()
  jumped.goes(3000)
  jumped.leaps(600_000)
  jumped.stops(4000)
  jumped.goes(2000)
  assert.equal(after(jumped), 'jump')
  // The wait after the jump is not a stop, and what came before it is no pace.
  assert.partialDeepStrictEqual(jumped.told[0]![1], { times: 1, total: 1200 })

  const reopened = film()
  reopened.goes(3000)
  reopened.leaps(0, 'change')
  reopened.stops(4000)
  reopened.goes(2000)
  assert.equal(after(reopened), 'change')

  // The player sends the file it opened again to its place.
  const returned = film()
  returned.goes(3000)
  returned.leaps(0, 'change')
  returned.leaps(600_000, undefined, true)
  returned.goes(2000)
  assert.equal(after(returned), 'change')

  const left = film()
  left.goes(3000)
  left.leaps(0, 'change')
  left.leaps(600_000, undefined, true)
  left.leaps(900_000)
  left.goes(2000)
  assert.equal(after(left), 'jump')

  // The player skips a part of a film that plays.
  const skipped = film()
  skipped.goes(3000)
  skipped.leaps(600_000, undefined, true)
  skipped.goes(2000)
  assert.equal(after(skipped), 'jump')
})

void test('a picture that breaks says nothing of a stop', () => {
  const f = film()
  f.plays(10)
  f.plays(8, 1, 11)
  f.end()
  const said = Object.keys(f.told[0]![1])
  assert.deepEqual(
    new Set(said),
    new Set(['times', 'total', 'longest', 'played', 'shown', 'dropped']),
  )
})
