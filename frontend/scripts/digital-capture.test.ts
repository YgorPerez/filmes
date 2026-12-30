import { expect, test } from 'vite-plus/test'
import { digitalCapture } from './digital-capture.ts'

const observer = {
  device: 'windows',
  synthetic: true,
  permission: true,
  protectedSurface: false,
  exclusive: true,
  audio: 'process-tree',
  picture: 'client-area',
  expectedPid: 34567,
  tracksReleased: true,
} as const

function journey() {
  return {
    version: 1,
    clock: 'monotonic-ms',
    pid: observer.expectedPid,
    seekToMs: 4000,
    closedAtMs: 840,
    events: ['play', 'pause', 'seek', 'resume', 'stop', 'exit'].map(
      (kind, i) => ({ kind, atMs: i * 200 }),
    ),
    frames: Array.from({ length: 8 }, (_, i) => ({
      atMs: i * 100,
      pixels: new Uint8Array(160 * 90).fill(i),
    })),
    audio: Array.from({ length: 80 }, (_, i) => ({
      atMs: i * 10,
      pcm: new Uint8Array(1764),
      format: 's16le',
      channels: 2,
      sampleRate: 44100,
      discontinuity: false,
    })),
  }
}

test('reports full coverage including pause and seek without exporting capture data', () => {
  const report = digitalCapture(observer, journey())
  expect(report).toMatchObject({
    version: 1,
    verdict: 'passed',
    reason: null,
    clock: 'monotonic-ms',
    play: 0,
    stop: 800,
    seekToMs: 4000,
    closeMs: 40,
    exitMs: 200,
    cleaned: true,
    picture: { count: 8, maxGapMs: 100 },
    audio: { samples: 35280, endMs: 800, maxErrorMs: 0 },
  })
  expect(JSON.stringify(report)).not.toMatch(/34567|pixels|pcm|path/)
})

test('requires both tracks from the same isolated browser tab', () => {
  const tab = {
    ...observer,
    device: 'browser',
    picture: 'tab',
    audio: 'tab',
    tab: { expected: 7, audio: 7, picture: 7 },
  } as const
  expect(digitalCapture(tab, journey()).verdict).toBe('passed')
  expect(
    digitalCapture({ ...tab, tab: { ...tab.tab, audio: 8 } }, journey()).reason,
  ).toBe('foreign-tab')
  expect(digitalCapture({ ...tab, exclusive: false }, journey()).reason).toBe(
    'unisolated-output',
  )
  expect(
    digitalCapture({ ...tab, audio: 'process-tree' }, journey()).verdict,
  ).toBe('unsupported')
})

test.each([
  [{ device: 'android' }, 'projection-and-playback-permission-required'],
  [{ device: 'cast' }, 'receiver-output-unavailable'],
  [{ permission: false }, 'permission-required'],
  [{ synthetic: false }, 'synthetic-only'],
  [{ protectedSurface: true }, 'protected-surface'],
  [{ audio: 'microphone' }, 'unisolated-output'],
  [{ picture: 'desktop' }, 'unisolated-output'],
] as const)(
  'rejects unavailable output before consuming evidence %j',
  (change, reason) => {
    expect(digitalCapture({ ...observer, ...change })).toMatchObject({
      verdict: 'unsupported',
      reason,
    })
  },
)

test('rejects foreign processes and missing evidence', () => {
  expect(
    digitalCapture({ ...observer, expectedPid: 42 }, journey()),
  ).toMatchObject({
    verdict: 'failed',
    reason: 'foreign-process',
  })
  expect(digitalCapture(observer).verdict).toBe('inconclusive')
})

test('measures missing startup, internal and trailing coverage', () => {
  for (const start of [0, 3, 6]) {
    const trial = journey()
    trial.frames.splice(start, start === 0 ? 3 : 2)
    trial.audio.splice(start * 10, 1)
    expect(digitalCapture(observer, trial)).toMatchObject({
      verdict: 'inconclusive',
      picture: { reason: 'picture-gap', maxGapMs: 300 },
      audio: { reason: 'audio-gap', maxErrorMs: 10 },
    })
  }
  const trial = journey()
  trial.audio.pop()
  expect(digitalCapture(observer, trial).reason).toBe('audio-gap')
})

test('rejects corrupt bytes, discontinuities, drift and out-of-order events', () => {
  const trial = journey()
  trial.audio[1].pcm = new Uint8Array(3)
  expect(digitalCapture(observer, trial).reason).toBe('invalid-packet')
  trial.audio[1].pcm = new Uint8Array(1764)
  trial.audio[5].discontinuity = true
  expect(digitalCapture(observer, trial).reason).toBe('audio-discontinuity')
  trial.audio[5].discontinuity = false
  trial.audio.forEach((block, i) => {
    block.atMs += i * 0.1
  })
  expect(digitalCapture(observer, trial).reason).toBe('audio-gap')
  trial.frames[1].pixels = new Uint8Array()
  expect(digitalCapture(observer, trial).reason).toBe('invalid-picture')
  trial.events.reverse()
  expect(digitalCapture(observer, trial).reason).toBe('invalid-timeline')
})

test('requires released tracks, bounded close and exit, and no output after closure', () => {
  expect(
    digitalCapture({ ...observer, tracksReleased: false }, journey()).verdict,
  ).toBe('failed')
  for (const closedAtMs of [799, 3801]) {
    expect(digitalCapture(observer, { ...journey(), closedAtMs }).reason).toBe(
      'cleanup-incomplete',
    )
  }
  const trial = journey()
  trial.frames.push({ ...trial.frames[0], atMs: 900 })
  expect(digitalCapture(observer, trial).verdict).toBe('failed')
  trial.frames.pop()
  trial.audio[79].atMs = 839
  expect(digitalCapture(observer, trial).verdict).toBe('failed')
  trial.audio.pop()
  trial.events[5].atMs = 3801
  expect(digitalCapture(observer, trial).verdict).toBe('failed')
})
