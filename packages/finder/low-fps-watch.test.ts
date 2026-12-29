import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PageFailure } from './failure-report.ts'
import { lowFpsWatch } from './low-fps-watch.ts'

function monitor() {
  const said: PageFailure[] = []
  let now = 1000
  const watch = lowFpsWatch({
    opened: 400,
    tell: (failure) => void said.push(failure),
  })
  return {
    said,
    watch,
    /** Advances the clock by `dt` ms and records one frame on `route`. */
    step(dt: number, route = '/explorar', active = true) {
      now += dt
      watch.frame(now, route, active)
    },
    /** Feeds `count` frames spaced by `dt` ms each on `route`. */
    frames(count: number, dt: number, route = '/explorar') {
      for (let i = 0; i < count; i++) {
        now += dt
        watch.frame(now, route, true)
      }
    },
  }
}

void test('emits page/low_fps when 1% low FPS drops below 30 over at least 2 s of active frames', () => {
  const m = monitor()
  // Start reference frame, then 50 frames at 40 ms each = 2,000 ms (25 fps).
  m.step(0, '/explorar')
  m.frames(50, 40, '/explorar')
  assert.deepEqual(m.said, [
    {
      operation: 'page',
      code: 'low_fps',
      route: '/explorar',
      fps: {
        low: 25,
        mean: 25,
        worst: 40,
        ms: 2000,
        frames: 50,
        late: 50,
        launch: 3000,
        open: 2600,
      },
    },
  ])
})

void test('does not emit when window is under 2 s or when 1% low FPS is at least 30', () => {
  const m = monitor()
  // 49 frames at 40 ms = 1,960 ms (< 2,000 ms) -> silent.
  m.step(0, '/explorar')
  m.frames(49, 40, '/explorar')
  m.watch.leave()
  assert.deepEqual(m.said, [])

  // 120 frames at 16.67 ms = ~2,000 ms (~60 fps) -> silent.
  m.step(0, '/filme/$id')
  m.frames(125, 16.67, '/filme/$id')
  assert.deepEqual(m.said, [])

  // Exactly 30 fps (33.33 ms per frame) -> low is 30, not < 30 -> silent.
  m.step(0, '/voce')
  m.frames(61, 1000 / 30, '/voce')
  assert.deepEqual(m.said, [])
})

void test('ignores idle frames, paused/hidden gaps, and single-frame gaps over 500 ms', () => {
  const m = monitor()
  m.step(0, '/explorar')
  // Smooth 60 fps for 1.5 s (90 frames at 16.67 ms = 1,500 ms).
  m.frames(90, 16.67, '/explorar')
  // A 2,000 ms single-frame gap (e.g. tab suspend) is ignored, not counted as a 2 s frame.
  m.step(2000, '/explorar')
  // Inactive frame breaks the chain without adding a gap.
  m.step(600, '/explorar', false)
  // Another 1 s of smooth 60 fps completes the 2 s window smoothly.
  m.step(100, '/explorar')
  m.frames(60, 16.67, '/explorar')
  assert.deepEqual(m.said, [])
})

void test('computes 1% low from the 99th-percentile frame time, not the mean', () => {
  const m = monitor()
  m.step(0, '/diario')
  // 118 smooth frames (16 ms) + 2 janky frames (60 ms) = 120 frames, 2,008 ms total.
  // Mean FPS is ~59.8, but p99 frame time is 60 ms -> 1% low is 16.7 fps (< 30).
  m.frames(118, 16, '/diario')
  m.frames(2, 60, '/diario')
  assert.equal(m.said.length, 1)
  assert.deepEqual(m.said[0], {
    operation: 'page',
    code: 'low_fps',
    route: '/diario',
    fps: {
      low: 16.7,
      mean: 60,
      worst: 60,
      ms: 2008,
      frames: 120,
      late: 2,
      launch: 3008,
      open: 2608,
    },
  })
})

void test('caps emission to at most one report per route per session, while allowing other routes', () => {
  const m = monitor()
  m.step(0, '/explorar')
  m.frames(120, 40, '/explorar')
  assert.equal(m.said.length, 1)
  assert.equal(m.said[0]?.route, '/explorar')

  // Switching to another route resets the window and can report once for that route.
  m.step(16, '/filme/$id')
  m.frames(50, 40, '/filme/$id')
  assert.equal(m.said.length, 2)
  assert.equal(m.said[1]?.route, '/filme/$id')

  // Returning to the first route stays silent for the rest of the session.
  m.step(16, '/explorar')
  m.frames(60, 40, '/explorar')
  assert.equal(m.said.length, 2)
})

void test('pause clears the in-progress window so frames across a pause do not merge', () => {
  const m = monitor()
  m.step(0, '/explorar')
  // 25 frames at 40 ms = 1,000 ms
  m.frames(25, 40, '/explorar')
  m.watch.pause()
  // 5 seconds idle, then resume with another 1,000 ms of 40 ms frames; must not combine with before pause.
  m.step(5000, '/explorar')
  m.frames(25, 40, '/explorar')
  assert.deepEqual(m.said, [])
})

void test('says how long the screen was open: from the one before it, or from its own opening', () => {
  const m = monitor()
  m.step(0, '/explorar')
  m.frames(20, 16, '/explorar')
  // Another route on the screen, at 1,360 ms.
  m.step(40, '/voce')
  m.frames(50, 40, '/voce')
  assert.partialDeepStrictEqual(m.said[0], {
    route: '/voce',
    fps: { launch: 3360, open: 2000 },
  })
  // Another title under the same route.
  m.step(0, '/filme/$id')
  m.frames(25, 40, '/filme/$id')
  m.watch.opened(4360)
  m.frames(25, 40, '/filme/$id')
  assert.partialDeepStrictEqual(m.said[1], {
    route: '/filme/$id',
    fps: { launch: 5360, open: 1000 },
  })
})
