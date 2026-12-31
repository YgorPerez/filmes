// @vitest-environment happy-dom
// A film's own subtitle that is slow or fails never reaches hls.js, which would
// stop the film (#5982).
import { Hls } from '@videojs/hlsjs-video'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { keepSubtitles, SUBTITLE_LATE } from './subtitle-loader'

/** The requests under way or done, answered by hand. */
let asked: Request[]

class Request {
  readyState = 0
  status = 0
  response: ArrayBuffer | null = null
  responseURL = ''
  responseType = ''
  aborted = false
  onreadystatechange: (() => void) | null = null
  constructor() {
    asked.push(this)
  }
  open(_: string, url: string) {
    this.responseURL = url
    this.readyState = 1
  }
  setRequestHeader() {}
  send() {}
  abort() {
    this.aborted = true
  }
  answer(status: number) {
    Object.assign(this, { status, readyState: 4, response: new ArrayBuffer(8) })
    this.onreadystatechange?.()
  }
}

beforeEach(() => {
  asked = []
  vi.useFakeTimers()
  vi.stubGlobal('XMLHttpRequest', Request)
  // hls.js logs the browser's own `window.status`, which happy-dom lacks.
  vi.stubGlobal('status', '')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A film at 21 s that asks for a piece of `type` from 20 to 24 s. */
function asks(type: 'subtitle' | 'main', { from = 20, paused = false } = {}) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 4 },
    currentTime: { value: 21 },
    paused: { value: paused },
  })
  const late: unknown[] = []
  video.addEventListener(SUBTITLE_LATE, (event) =>
    late.push((event as CustomEvent).detail),
  )
  const config = { ...Hls.DefaultConfig }
  const media = Object.assign(new EventTarget(), {
    engine: { config, media: video },
  })
  keepSubtitles(media as unknown as Parameters<typeof keepSubtitles>[0])
  media.dispatchEvent(new Event('loadstart'))
  const loader = new config.fLoader!(config)
  const told = {
    onSuccess: vi.fn<() => void>(),
    onError: vi.fn<() => void>(),
    onTimeout: vi.fn<() => void>(),
    onAbort: vi.fn<() => void>(),
  }
  const once = {
    maxNumRetry: 0,
    retryDelayMs: 0,
    maxRetryDelayMs: 0,
  }
  loader.load(
    {
      url: 'http://127.0.0.1/sub0-5.vtt',
      responseType: 'arraybuffer',
      frag: { type, start: from, end: from + 4 },
    } as Parameters<typeof loader.load>[0],
    {
      loadPolicy: {
        maxTimeToFirstByteMs: 10_000,
        maxLoadTimeMs: 120_000,
        timeoutRetry: once,
        errorRetry: once,
      },
    } as Parameters<typeof loader.load>[1],
    told,
  )
  return { loader, told, late }
}

test('asks for a subtitle until it comes, and hls.js hears only that', () => {
  const { told } = asks('subtitle')
  for (const status of [504, 404, 500, 504, 504, 504, 504, 504]) {
    asked.at(-1)!.answer(status)
    vi.advanceTimersByTime(1000)
  }
  // No answer at all, for the time hls.js gives any request.
  vi.advanceTimersByTime(11_000)
  expect(asked).toHaveLength(10)
  expect(asked[8]!.aborted).toBe(true)
  expect(told.onError).not.toHaveBeenCalled()
  expect(told.onTimeout).not.toHaveBeenCalled()
  asked.at(-1)!.answer(200)
  expect(told.onSuccess).toHaveBeenCalledOnce()
})

test('leaves the film its errors', () => {
  const { told } = asks('main')
  asked[0]!.answer(504)
  vi.advanceTimersByTime(5000)
  expect(told.onError).toHaveBeenCalledOnce()
  expect(asked).toHaveLength(1)
})

test('says once that the text of this moment is late, and why', () => {
  const { late, loader } = asks('subtitle')
  asked[0]!.answer(504)
  vi.advanceTimersByTime(1900)
  expect(late).toEqual([])
  vi.advanceTimersByTime(20_000)
  expect(late).toEqual(['http_504'])
  loader.destroy()
})

test.each([
  ['of a later moment', { from: 24 }],
  ['while paused', { paused: true }],
])('says nothing of text %s', (_, piece) => {
  const { late, loader } = asks('subtitle', piece)
  vi.advanceTimersByTime(20_000)
  expect(late).toEqual([])
  loader.destroy()
})

test('stops asking when the piece is no longer wanted', () => {
  const { late, loader, told } = asks('subtitle')
  asked[0]!.answer(504)
  loader.abort()
  loader.destroy()
  vi.advanceTimersByTime(20_000)
  expect(asked).toHaveLength(1)
  expect(told.onAbort).toHaveBeenCalledOnce()
  expect(late).toEqual([])
})
