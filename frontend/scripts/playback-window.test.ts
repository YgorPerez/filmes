import { expect, test } from 'vite-plus/test'
import { desktopWindow, measureWindow } from './playback-window'

function sample(
  at: number,
  position: number,
  audio: string,
  language = 'eng',
  cache = 'no',
) {
  return JSON.stringify([
    at,
    String(position),
    '615',
    '720',
    String(position * 12),
    cache,
    'no',
    audio,
    false,
    [['audio', '1', language, 'yes']],
    'P',
    'yes',
    '48000',
  ])
}

test('only concurrent frame, position and selected original audio progress starts the decoder window', () => {
  const lines = [
    sample(0, 1, '1', 'por'),
    sample(250, 2, '2', 'por'),
    sample(500, 3, ''),
    sample(750, 4, '4'),
    sample(1000, 4, '4.25'),
    sample(1250, 4.25, '4.5'),
  ]
  expect(desktopWindow(lines.slice(0, -1), 0, 'en')).toBeNull()
  expect(desktopWindow(lines, 0, 'en')).toMatchObject({
    startMs: 1250,
    complete: false,
  })
})

test('a sampled cache pause and a sampling gap stay separate in a ten minute window', () => {
  const lines = Array.from({ length: 2403 }, (_, i) =>
    sample(250 * i, i / 4, String(i / 4), 'eng', i === 2 ? 'yes' : 'no'),
  )
  lines.splice(10, 2)
  expect(desktopWindow(lines, 0, 'en')).toMatchObject({
    startMs: 250,
    complete: false,
    verdict: 'inconclusive',
    elapsedMs: 600000,
    cacheMs: 250,
    unknownMs: 750,
    progress: 600,
    heights: [720],
  })
})

function frozen(ticks: number) {
  return Array.from({ length: 2402 }, (_, i) => {
    const position = Math.max(1, i - ticks) / 4
    const clock = i === 0 ? 0 : position
    return sample(i * 250, clock, String(clock))
  })
}

test('ready flags cannot hide a frozen decoder at the strict six second boundary', () => {
  expect(desktopWindow(frozen(24), 0, 'en')).toMatchObject({
    complete: true,
    waitMs: 6000,
    verdict: 'fail',
  })
  expect(desktopWindow(frozen(23), 0, 'en')).toMatchObject({
    complete: true,
    waitMs: 5750,
    verdict: 'pass',
  })
})

test('lost audio, pause, seek and missing tail cannot qualify a window', () => {
  for (const [field, value] of [
    [7, ''],
    [6, 'yes'],
    [1, '80'],
    [1, '0'],
  ] as const) {
    const lines = frozen(0)
    const row = JSON.parse(lines[20]!) as unknown[]
    row[field] = value
    lines[20] = JSON.stringify(row)
    expect(desktopWindow(lines, 0, 'en')).toMatchObject({
      complete: false,
      verdict: 'inconclusive',
    })
  }
  expect(desktopWindow(frozen(0).slice(0, -1), 0, 'en')).toMatchObject({
    complete: false,
    unknownMs: 250,
    verdict: 'inconclusive',
  })
})

test('slow progress is not a clean window and a short control never certifies ten minutes', () => {
  const slow = Array.from({ length: 2402 }, (_, i) =>
    sample(i * 250, i / 8, String(i / 8)),
  )
  expect(desktopWindow(slow, 0, 'en')).toMatchObject({
    verdict: 'inconclusive',
  })
  expect(desktopWindow(frozen(0), 0, 'en', 10000)).toMatchObject({
    complete: true,
    verdict: 'inconclusive',
  })
})

test('Web waiting between samples counts once even if frames also stop', () => {
  const first = {
    at: 0,
    position: 0,
    frame: 0,
    ready: true,
    height: 720,
    cache: false,
    cue: false,
    waitingMs: 0,
  }
  const second = { ...first, at: 250, position: 0.15, frame: 2, waitingMs: 100 }
  const third = { ...second, at: 500, waitingMs: 350 }
  expect(measureWindow(first, [second, third], 500)).toMatchObject({
    complete: true,
    waitMs: 350,
  })
})

test('a changed resolution or six seconds of clock loss cannot pass on sampled waits alone', () => {
  const lines = frozen(23)
  lines[2400] = sample(600000, 594.125, '594.125')
  lines[2401] = sample(600250, 594.25, '594.25')
  expect(desktopWindow(lines, 0, 'en')?.verdict).not.toBe('pass')
  const changed = frozen(0)
  changed[5] = changed[5]!.replace('"720"', '"480"')
  expect(desktopWindow(changed, 0, 'en')).toMatchObject({
    heights: [720, 480],
    verdict: 'inconclusive',
  })
})

test('an isolated audio stall counts even while position and video keep moving', () => {
  const lines = frozen(0)
  for (let i = 2; i < lines.length; i++) {
    lines[i] = sample(i * 250, i / 4, String(Math.max(1, i - 24) / 4))
  }
  expect(desktopWindow(lines, 0, 'en')).toMatchObject({
    complete: true,
    progress: 600,
    waitMs: 6000,
    verdict: 'fail',
  })
})
