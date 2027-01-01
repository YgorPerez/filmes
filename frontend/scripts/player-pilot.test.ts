import media from '../../packages/finder/alignment-golden.json' with { type: 'json' }
import { expect, test } from 'vite-plus/test'
import { fixture, observe, report } from './player-pilot.ts'

test('requires advancing pictures and original audio before counting playback', () => {
  const trial = observe()
  trial.sample(100, 1, 0)
  trial.sample(200, 2, 0)
  trial.sample(300, 2, 440)
  expect(trial.result.start).toBeNull()
  trial.sample(400, 3, 440)
  expect(trial.result.start).toBe(400)
  trial.sample(500, 4, 880)
  expect(trial.result.failure).toBe('alternate')
})

test('counts a freeze once, including an unfinished gap at the deadline', () => {
  const trial = observe()
  trial.sample(0, 1, 440)
  trial.sample(100, 2, 440)
  trial.sample(200, 3, 440)
  trial.sample(1200, 3, 440)
  trial.sample(2200, 3, 440)
  trial.sample(2300, 4, 440)
  trial.sample(3300, 5, 0)
  expect(trial.result).toMatchObject({ stalls: 2, waiting: 3100 })
})

test('binds the long capture to its resolution, tracks and timed markers', () => {
  const film = fixture('/2160-long.mkv')
  expect(film).toMatchObject({
    width: 3840,
    height: 2160,
    seconds: 660,
    original: 440,
    alternate: 880,
    cues: [
      ['INÍCIO', 1],
      ['CHEGADA', 631],
    ],
  })
  expect(film.sha256).not.toBe(fixture('/1080-long.mkv').sha256)
  expect(fixture('/1080.mkv')).toMatchObject({
    seconds: 12,
    alternate: null,
    cues: [],
  })
  expect(() => fixture('/other.mkv')).toThrow('unknown fixture')
})

const path = '/1080-long.mkv'
const sha256 = fixture(path).sha256

test('keeps cancellation and unsupported starts separate from zero waiting', () => {
  const unopened = { path, sha256, run: { start: null, waiting: 0 } }
  expect(report({ ...unopened, cancel: true })).toMatchObject({
    status: 'cancelled',
    waiting: null,
  })
  expect(report({ ...unopened, error: 4032 })).toMatchObject({
    status: 'failed',
    error: 4032,
    waiting: null,
    start: null,
    cpu: null,
    peak: null,
  })
})

test('requires a complete window, matching input and quality, recovery, cues and cleanup', () => {
  const capture = {
    path,
    sha256,
    width: 1920,
    height: 1080,
    track: 1,
    hz: [445],
    run: { start: 8000, duration: 608000, waiting: 5999 },
    beforeSeek: { time: 599, frames: 7199 },
    seek: { start: 400 },
    cues: [
      ['INÍCIO', 1.1],
      ['CHEGADA', 631.2],
    ] as const,
    cleanup: 'closed',
    left: 0,
    cpu: 400,
    peak: 1000000,
  }
  expect(report(capture)).toMatchObject({
    eligible: true,
    recovery: 400,
    sync: true,
  })
  for (const change of [
    { sha256: 'different' },
    { width: 1280 },
    { canvas: 960 },
    { hz: [880] },
    { hz: [] },
    { hz: [440, 880] },
    { hz: undefined },
    { track: 2 },
    { run: { ...capture.run, duration: 607999 } },
    { run: { ...capture.run, waiting: 6000 } },
    { beforeSeek: { time: 12, frames: 144 } },
    {
      cues: [
        ['INÍCIO', 1.1],
        ['CHEGADA', 634],
      ] as const,
    },
    { seek: { start: null } },
    { seek: undefined },
    { seek: { start: 400, failure: 'alternate' } },
    { cleanup: 'timeout' },
    { cpu: undefined },
    { left: 1 },
    { peak: undefined },
  ])
    expect(report({ ...capture, ...change }).eligible).toBe(false)
})

test('ends a synthetic window at the startup deadline or after the full observed duration', () => {
  const trial = observe()
  expect(trial.deadline(19999, 5)).toBe('running')
  expect(trial.deadline(20000, 5)).toBe('timeout')
  trial.sample(100, 1, 440)
  trial.sample(200, 2, 440)
  expect(trial.deadline(5199, 5)).toBe('running')
  expect(trial.deadline(5200, 5)).toBe('complete')
})

test('reports preview eligibility independently from playback success', () => {
  const trial = observe()
  const place = {
    atMs: 250,
    revision: 1,
    original: 'jpn',
    network: 'wired',
    extraBytes: 0,
  }
  expect(media.shifted.samples.map((frame) => frame.pcm)).toEqual(
    media.film.samples.map((frame) => frame.pcm),
  )
  expect(media.shifted.samples.map((frame) => frame.audioMs)).toEqual([
    50, 300, 550, 800,
  ])
  for (const [candidate, reason] of [
    [media.aligned, 'aligned'],
    [media.cut, 'scene'],
    [media.audio, 'audio'],
    [media.shifted, 'audio'],
    [media.captions, 'captions'],
  ] as const) {
    expect(trial.preview(place, media.film, candidate)).toBe(reason)
    expect(trial.result.start).toBeNull()
  }
})
