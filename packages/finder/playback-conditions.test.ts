import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { observeConditions } from './playback-conditions.ts'
import type { PlayEvent } from './playback-start.ts'
import { tellStart } from './playback-start-report.ts'
import { startClock } from './start-intent.ts'

/** A film that plays well unless `frozen`, on a clock the test moves. */
function playing(t: TestContext) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  let frames = 0
  const film = { frozen: false }
  const video = {
    paused: false,
    readyState: 4,
    get currentTime() {
      return now / 1000
    },
    buffered: { length: 1, start: () => 0, end: () => now / 1000 + 30 },
    getVideoPlaybackQuality: () => ({
      totalVideoFrames: film.frozen ? frames : ++frames,
      droppedVideoFrames: 0,
    }),
    hasAttribute: () => false,
  } as unknown as HTMLVideoElement
  return {
    film,
    video,
    run: (seconds: number) => {
      for (let second = 0; second < seconds; second++) {
        now += 1000
        t.mock.timers.tick(1000)
      }
    },
  }
}

void test('two quiet hours keep the whole timeline and send little', (t) => {
  const { video, run } = playing(t)
  let sent = 0
  const origin = startClock()
  const teller = tellStart(
    { id: '0'.repeat(32), mode: 'phone', sample: 'controlled', events: [] },
    (report) => {
      sent += JSON.stringify(report).length
      return true
    },
  )
  teller.tell({ type: 'started', at: origin, trigger: 'play' })
  const conditions = observeConditions(video, teller.record)
  run(7200)
  conditions.stop()
  const report = teller.report()
  const entries = 'timeline' in report ? report.timeline!.entries : []
  assert.equal(entries[1]?.type, 'conditions')
  assert.ok(!entries.some(({ type }) => type === 'gap'))
  assert.ok(sent < 2_000_000, `${sent} bytes`)
})

void test('the minute after a risk is told each ten seconds', (t) => {
  const { film, video, run } = playing(t)
  const at: number[] = []
  const origin = startClock()
  observeConditions(video, (event: PlayEvent) => {
    at.push(Math.round((event.at - origin) / 1000))
  })
  run(200)
  film.frozen = true
  run(1)
  film.frozen = false
  run(144)
  const before = [1, 2, 3, 4, 5, 15, 25, 35, 45, 55, 115, 175]
  const around = [197, 198, 199, 200, 201, 202, 203, 204, 205, 206]
  const after = [216, 226, 236, 246, 256, 316]
  assert.deepEqual(at, [...before, ...around, ...after])
})

void test('a film that stands for long is told as a quiet one until it moves', (t) => {
  const { film, video, run } = playing(t)
  const at: number[] = []
  const origin = startClock()
  observeConditions(video, (event: PlayEvent) => {
    at.push(Math.round((event.at - origin) / 1000))
  })
  const seconds = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i)
  run(20)
  film.frozen = true
  run(600)
  film.frozen = false
  run(20)
  const stands = [65, 75, 85, 95, 105, 165, 225, 285, 345, 405, 465, 525, 585]
  assert.deepEqual(
    at.filter((second) => second > 20),
    [...seconds(21, 55), ...stands, ...seconds(617, 626), 636],
  )
})
