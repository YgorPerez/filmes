import { describe, expect, test } from 'vite-plus/test'
import { loadingStep, type LoadingMedia } from './player-loading'

const ranges = (...spans: [number, number][]) =>
  ({
    length: spans.length,
    start: (i: number) => spans[i]![0],
    end: (i: number) => spans[i]![1],
  }) as TimeRanges

const media = (over: Partial<LoadingMedia>): LoadingMedia => ({
  error: null,
  readyState: 1,
  buffered: ranges(),
  currentTime: 0,
  duration: 600,
  ...over,
})

describe('loadingStep', () => {
  test('connecting until the header arrives', () => {
    expect(loadingStep(media({ readyState: 0 }), false)).toBe('Conectando')
  })

  test('nothing once the first frame is there, or on an error', () => {
    expect(loadingStep(media({ readyState: 2 }), false)).toBeNull()
    expect(
      loadingStep(media({ error: {} as MediaError, readyState: 0 }), false),
    ).toBeNull()
  })

  test('the share of the first 10 seconds that arrived', () => {
    const video = media({ buffered: ranges([0, 4]) })
    expect(loadingStep(video, false)).toBe('Carregando 40%')
  })

  test('the first seconds of a short file are all of it', () => {
    const video = media({ duration: 5, buffered: ranges([0, 2.5]) })
    expect(loadingStep(video, false)).toBe('Carregando 50%')
  })

  test('from a resumed position, the range around it counts', () => {
    const video = media({
      currentTime: 100,
      buffered: ranges([0, 30], [99, 107]),
    })
    expect(loadingStep(video, false)).toBe('Carregando 70%')
  })

  test('no number before a range reaches the playhead', () => {
    expect(loadingStep(media({ buffered: ranges([20, 30]) }), false)).toBe(
      'Carregando',
    )
  })

  test('done once the first seconds are in, or the browser settled', () => {
    expect(loadingStep(media({ buffered: ranges([0, 12]) }), false)).toBeNull()
    expect(loadingStep(media({}), true)).toBeNull()
  })

  test('a settled source still connecting is still connecting', () => {
    expect(loadingStep(media({ readyState: 0 }), true)).toBe('Conectando')
  })
})
