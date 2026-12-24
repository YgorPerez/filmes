import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { outcomeAttempt, playbackContext } from './playback-outcome.ts'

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
