import { expect, test } from 'vite-plus/test'
import { desktopWindow } from './playback-window'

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
    complete: true,
    elapsedMs: 600000,
    cacheMs: 250,
    unknownMs: 750,
    progress: 600,
    heights: [720],
  })
})
