import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  FilmSpeedWatch,
  KEEPS_MS,
  LEAST_BYTES,
  MEASURE_WAIT_MS,
  NETWORKS,
  MOVES_KEEPS_MS,
  NetworkSpeeds,
  NetworkSpeedWatch,
  networkStep,
  PlayNetwork,
  PLAYS,
  WINDOW_MS,
} from './network-speed.ts'

type Step = { forMs: number; bytes: number; rests?: boolean }
const golden = JSON.parse(
  readFileSync(new URL('./network-speed-golden.json', import.meta.url), 'utf8'),
) as {
  watch: { name: string; steps: Step[]; speed: number | null }[]
  kept: {
    name: string
    plays: { network: string; play: string; speed: number; atMs: number }[]
    nowMs: number
    speed: number | null
  }[]
} & Record<string, unknown>
const LOOK_MS = 500

function storage() {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  }
}

void test('the numbers are the ones of the app (#5448)', () => {
  assert.equal(golden.windowMs, WINDOW_MS)
  assert.equal(golden.leastBytes, LEAST_BYTES)
  assert.equal(golden.plays, PLAYS)
  assert.equal(golden.networks, NETWORKS)
  assert.equal(golden.keepsMs, KEEPS_MS)
})

void test('a speed is kept only when the network was the limit (#5448)', () => {
  assert.ok(golden.watch.length)
  for (const { name, steps, speed } of golden.watch) {
    const watch = new NetworkSpeedWatch()
    let [now, total] = [0, 0]
    watch.look(now, total, true)
    for (const { forMs, bytes, rests } of steps)
      for (let left = forMs; left > 0; left -= LOOK_MS) {
        now += LOOK_MS
        total += (bytes * LOOK_MS) / 1000
        watch.look(now, total, !rests)
      }
    assert.equal(watch.best || null, speed, name)
  }
})

void test('what the network usually brings is by its last plays (#5448)', () => {
  assert.ok(golden.kept.length)
  for (const { name, plays, nowMs, speed } of golden.kept) {
    let now = 0
    const speeds = new NetworkSpeeds(storage(), KEEPS_MS, () => now)
    for (const { network, play, speed, atMs } of plays) {
      now = atMs
      speeds.saw(network, play, speed)
    }
    now = nowMs
    assert.equal(speeds.usual('home') ?? null, speed, name)
  }
})

void test('the networks used last are kept, and a storage that fails keeps none', () => {
  const speeds = new NetworkSpeeds(storage(), KEEPS_MS, () => 0)
  for (let i = 0; i <= NETWORKS; i++) speeds.saw(`n${i}`, 'a', 1e6 + i)
  assert.equal(speeds.usual('n0'), undefined)
  assert.equal(speeds.usual('n1'), 1e6 + 1)
  for (const said of ['{', '{}', '[null,{"network":"home"}]']) {
    const broken = {
      getItem: () => said,
      setItem: () => {
        throw new Error('full')
      },
    }
    const none = new NetworkSpeeds(broken, KEEPS_MS, () => 0)
    assert.equal(none.usual('home'), undefined)
    // A full storage is no failure of the play.
    none.saw('home', 'a', 1)
  }
})

void test("a browser's film is measured by how much of it arrives, but not at its own pace", () => {
  const LENGTH = 7_200_000
  const measured = (pace: number, size: number | undefined = 7.2e9) => {
    const watch = new FilmSpeedWatch()
    let found: number | undefined
    for (let now = 0; now <= 20_000; now += LOOK_MS) {
      const film = { at: now, held: 20_000 + now * (pace - 1), speed: 1 }
      found =
        watch.look(now, { ...film, left: LENGTH - now }, size, true) ?? found
    }
    return found
  }
  // A second of this film has 1 MB.
  assert.equal(measured(0.5), 500_000)
  assert.equal(measured(3), 3_000_000)
  assert.equal(measured(1), undefined)
  assert.equal(measured(3, 0), undefined)
})

void test('a play sends one speed to the end, and another file is measured anew', () => {
  const kept = storage()
  const film = { at: 0, held: 0, left: 7_200_000, speed: 1 }
  const watch = (
    play: PlayNetwork,
    size: number,
    pace: number,
    fileId = 'a',
  ) => {
    for (let now = 0; now <= 10_000; now += LOOK_MS)
      play.look(now, { ...film, held: now * pace }, { fileId, size }, true)
  }
  const first = new PlayNetwork(kept)
  assert.equal(first.speed, undefined)
  watch(first, 7.2e9, 3)
  assert.equal(first.speed, undefined)
  assert.equal(new PlayNetwork(kept).speed, 3_000_000)

  const changes = new PlayNetwork(storage())
  changes.look(0, { ...film, held: 10_000 }, { fileId: 'a', size: 1e9 }, true)
  changes.look(
    9000,
    { ...film, held: 10_000 },
    { fileId: 'b', size: 5e10 },
    true,
  )
  assert.equal(changes.speed, undefined)
})

void test('a browser that moves forgets sooner', () => {
  let now = 0
  const speeds = new NetworkSpeeds(storage(), MOVES_KEEPS_MS, () => now)
  speeds.saw('unknown', 'a', 1e6)
  now = MOVES_KEEPS_MS - 1
  assert.equal(speeds.usual('unknown'), 1e6)
  now++
  assert.equal(speeds.usual('unknown'), undefined)
})

void test('a report says the speed that was sent and whether the file fits it', () => {
  assert.deepEqual(networkStep(5e6, { fits: false }), {
    step: 'network',
    reason: 'too_heavy',
    speed: 5e6,
  })
  assert.equal(networkStep(5e6, { fits: true }).reason, 'fits')
  assert.equal(networkStep(5e6, undefined).reason, 'unknown')
})

void test('only a first measure about to be whole is waited for (#5560)', () => {
  const HELD = 5000
  const near = WINDOW_MS - MEASURE_WAIT_MS
  const watch = new NetworkSpeedWatch()
  assert.equal(watch.almost(0, HELD), false)
  watch.look(0, 0, true)
  // Nothing came yet.
  assert.equal(watch.almost(near, HELD), false)
  watch.look(LOOK_MS, 1e6, true)
  assert.equal(watch.almost(near - LOOK_MS, HELD), false)
  assert.equal(watch.almost(near, HELD), true)
  assert.equal(watch.almost(near, HELD - 1), false)
  assert.equal(watch.almost(WINDOW_MS, HELD), false)
  watch.look(WINDOW_MS, 8e6, true)
  assert.equal(watch.best, 1e6)
  assert.equal(watch.almost(near, HELD), false)
  const rested = new NetworkSpeedWatch()
  rested.look(0, 0, true)
  rested.look(LOOK_MS, 1e6, true)
  rested.look(near, 1e6, false)
  assert.equal(rested.almost(near, HELD), false)
})
