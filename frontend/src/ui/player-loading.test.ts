import { describe, expect, test } from 'vite-plus/test'
import { loadingStep, watchLoading, type LoadingMedia } from './player-loading'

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
  paused: false,
  ...over,
})

describe('loadingStep', () => {
  test('connecting until the header arrives', () => {
    expect(loadingStep(media({ readyState: 0 }), false)).toBe('Conectando')
  })

  test('nothing once the first frame is there', () => {
    expect(loadingStep(media({ readyState: 2 }), false)).toBeNull()
  })

  test('a source that failed before its first frame is still loading: another comes', () => {
    const failed = media({ error: {} as MediaError, readyState: 0 })
    expect(loadingStep(failed, false)).toBe('Conectando')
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

  test('playing, the first seconds or a settled browser are not a frame', () => {
    expect(loadingStep(media({ buffered: ranges([0, 12]) }), false)).toBe(
      'Carregando 100%',
    )
    expect(loadingStep(media({}), true)).toBe('Carregando')
  })

  test('paused, they are all it does until Play', () => {
    const paused = { paused: true }
    expect(
      loadingStep(media({ ...paused, buffered: ranges([0, 12]) }), false),
    ).toBeNull()
    expect(loadingStep(media(paused), true)).toBeNull()
    expect(loadingStep(media(paused), false)).toBe('Carregando')
  })

  test('a settled source still connecting is still connecting', () => {
    expect(loadingStep(media({ readyState: 0 }), true)).toBe('Conectando')
  })
})

describe('watchLoading', () => {
  function watched(over: Partial<LoadingMedia> = {}) {
    const video = Object.assign(new EventTarget(), media(over))
    const steps: (string | null)[] = []
    watchLoading(video, (step) => steps.push(step))
    return {
      now: () => steps.at(-1),
      hear: (event: string, change: Partial<LoadingMedia> = {}) => {
        Object.assign(video, change)
        video.dispatchEvent(new Event(event))
      },
    }
  }

  test('a film that plays loads until its first frame, whatever the browser fetches', () => {
    const { now, hear } = watched({ readyState: 0 })
    expect(now()).toBe('Conectando')
    hear('loadedmetadata', { readyState: 1 })
    hear('suspend')
    expect(now()).toBe('Carregando')
    hear('progress', { buffered: ranges([0, 30]) })
    expect(now()).toBe('Carregando 100%')
    hear('loadeddata', { readyState: 2 })
    expect(now()).toBeNull()
    // A stall after it is the spinner's.
    hear('progress', { readyState: 1 })
    expect(now()).toBeNull()
  })

  test('paused, or with its autoplay refused, it lets her reach Play, and Play loads on', () => {
    const { now, hear } = watched({ paused: true })
    hear('suspend')
    expect(now()).toBeNull()
    hear('progress', { buffered: ranges([0, 2]) })
    expect(now()).toBeNull()
    hear('play', { paused: false })
    expect(now()).toBe('Carregando 20%')
    hear('pause', { paused: true })
    expect(now()).toBeNull()
    hear('play', { paused: false })
    hear('loadeddata', { readyState: 2 })
    expect(now()).toBeNull()
  })

  test('a source that fails before its first frame keeps loading', () => {
    const { now, hear } = watched({ readyState: 0 })
    hear('error', { error: {} as MediaError })
    expect(now()).toBe('Conectando')
  })
})
