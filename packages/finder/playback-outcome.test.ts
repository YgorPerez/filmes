import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  isMetered,
  outcomeAttempt,
  playbackContext,
  playTimer,
  SLOW_START_MS,
  slowStartMs,
  watchConnection,
} from './playback-outcome.ts'

void test('the device says only a coarse class and network type', () => {
  const phone = { coarse: true, width: 412, height: 915 }
  assert.deepEqual(playbackContext(phone, { type: 'cellular' }), {
    device: 'phone',
    network: 'cellular',
  })
  assert.deepEqual(
    playbackContext(
      { coarse: true, width: 1280, height: 800 },
      { type: 'wifi' },
    ),
    { device: 'tablet', network: 'wifi' },
  )
  assert.deepEqual(
    playbackContext(
      { coarse: false, width: 1920, height: 1080 },
      { type: 'ethernet' },
    ),
    { device: 'desktop', network: 'wired' },
  )
  // Most desktop browsers do not expose the connection.
  assert.deepEqual(
    playbackContext({ coarse: false, width: 1920, height: 1080 }, undefined),
    { device: 'desktop', network: 'unknown' },
  )
  assert.equal(playbackContext(phone, { type: 'bluetooth' }).network, 'unknown')
})

void test('only a network known to be counted, or data saving, holds back what she did not ask for', (t) => {
  const says = (connection?: { type?: string; saveData?: boolean }) => {
    t.mock.getter(
      globalThis,
      'navigator',
      () => ({ connection }) as unknown as Navigator,
    )
    return isMetered()
  }
  assert.equal(says({ type: 'cellular' }), true)
  assert.equal(says({ type: 'wifi', saveData: true }), true)
  assert.equal(says({ type: 'wifi' }), false)
  // An iPhone has no `connection`.
  assert.equal(says(), false)
})

void test('a new estimate of the same network is no change of the connection (#6251)', (t) => {
  const connection = Object.assign(new EventTarget(), {
    type: 'wifi',
    saveData: false,
    downlink: 10,
  })
  t.mock.getter(
    globalThis,
    'navigator',
    () => ({ connection }) as unknown as Navigator,
  )
  let changes = 0
  const stop = watchConnection(() => changes++)
  const says = (now: object) => {
    Object.assign(connection, now)
    connection.dispatchEvent(new Event('change'))
    return changes
  }
  assert.equal(says({ downlink: 2 }), 0)
  assert.equal(says({ type: 'ethernet' }), 1)
  assert.equal(says({ downlink: 9 }), 1)
  assert.equal(says({ saveData: true }), 2)
  stop()
  assert.equal(says({ type: 'cellular' }), 2)
})

const details = [
  { next: 1, fileId: 'a'.repeat(64), addons: ['brazuca', 'torrentio'] },
  { next: 2, fileId: 'b'.repeat(64) },
]

void test('an attempt names the provider that lists the file and how it arrived', () => {
  const debrid = { fileId: 'a'.repeat(64), linkId: 'l', sourceDetails: details }
  assert.deepEqual(outcomeAttempt(debrid), {
    fileId: 'a'.repeat(64),
    provider: 'brazuca',
    route: 'debrid',
  })
  // A torrent played on the device itself.
  assert.equal(
    outcomeAttempt({
      fileId: 'a'.repeat(64),
      local: true,
      sourceDetails: details,
    })?.route,
    'torrent',
  )
})

void test('a file with no known provider, or one she supplied, is not reported', () => {
  assert.equal(
    outcomeAttempt({
      fileId: 'b'.repeat(64),
      linkId: 'l',
      sourceDetails: details,
    }),
    undefined,
  )
  assert.equal(
    outcomeAttempt({ linkId: 'l', sourceDetails: details }),
    undefined,
  )
  assert.equal(
    outcomeAttempt({
      fileId: 'a'.repeat(64),
      supplied: true,
      sourceDetails: details,
    }),
    undefined,
  )
  // A curated direct file comes through no addon and no local torrent.
  assert.equal(
    outcomeAttempt({ fileId: 'a'.repeat(64), sourceDetails: details }),
    undefined,
  )
})

void test('a play is timed from the tap to its first frame, each stage the first time, and told once', () => {
  let now = 500
  const timer = playTimer(() => now)
  timer.start()
  now = 1400
  timer.mark('list')
  // Another language asked for before anything played.
  timer.start()
  now = 3000
  timer.mark('list')
  timer.mark('firstBytes')
  timer.via('debrid')
  now = 3500
  assert.deepEqual(timer.end('firstFrame'), {
    route: 'debrid',
    stages: { list: 900, firstBytes: 2500, firstFrame: 3000 },
  })
  timer.mark('playerReady')
  assert.equal(timer.end('failed'), undefined)
})

void test('a play that ends without a frame says so, one she left how long she waited, and one dropped nothing', () => {
  let now = 0
  const timer = playTimer(() => now)
  timer.start()
  now = 7000
  assert.deepEqual(timer.end('failed'), {
    route: 'none',
    stages: { failed: 7000 },
  })
  timer.start()
  now = 7800
  timer.mark('list')
  timer.via('torrent')
  now = 27_000
  assert.deepEqual(timer.end('left'), {
    route: 'torrent',
    stages: { list: 800, left: 20_000 },
  })
  timer.start()
  timer.drop()
  assert.equal(timer.end('left'), undefined)
})

void test('a play whose autoplay the browser refuses ends when the player is ready, not at her second tap', () => {
  let now = 0
  const timer = playTimer(() => now)
  timer.start()
  now = 2000
  timer.mark('playerReady')
  // The refusal is heard a little later.
  now = 2300
  assert.deepEqual(timer.end('awaitingTap'), {
    route: 'none',
    stages: { playerReady: 2000, awaitingTap: 2000 },
  })
  now = 60_000
  assert.equal(timer.end('firstFrame'), undefined)
})

void test('slowStartMs reports only firstFrame or left past 8,000 ms, never fast starts or failures', () => {
  assert.equal(SLOW_START_MS, 8_000)
  assert.equal(slowStartMs('firstFrame', { firstFrame: 8_000 }), undefined)
  assert.equal(slowStartMs('firstFrame', { firstFrame: 8_001 }), 8_001)
  assert.equal(slowStartMs('left', { left: 8_000 }), undefined)
  assert.equal(slowStartMs('left', { left: 12_500 }), 12_500)
  assert.equal(slowStartMs('failed', { failed: 15_000 }), undefined)
  assert.equal(slowStartMs('awaitingTap', { awaitingTap: 15_000 }), undefined)
})
