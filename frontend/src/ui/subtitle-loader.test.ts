// @vitest-environment happy-dom
// A film's own subtitle that is slow or fails never reaches hls.js, which would
// stop the film (#5982).
import { Hls } from '@videojs/hlsjs-video'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { raceEpisode } from './episode-loader'
import { keepSubtitles, SUBTITLE_LATE } from './subtitle-loader'

/** The requests under way or done, answered by hand. */
let asked: Request[]

class Request {
  readyState = 0
  status = 0
  response: ArrayBuffer | null = null
  responseText = '#EXTM3U'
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
function asks(
  type: 'subtitle' | 'main',
  { from = 20, paused = false, readyState = 4 } = {},
) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: readyState, writable: true },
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
  return { loader, told, late, video }
}

test('asks for a subtitle until it comes, and hls.js hears only that', () => {
  const { told } = asks('subtitle')
  for (const status of [504, 502, 500, 504, 504, 504, 504, 504]) {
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
  ['while the film itself waits', { readyState: 2 }],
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

/** A film that plays, with a track on whose playlist is asked for as hls.js
 * does, which gives no request a second try. */
function asksPlaylist(type = 'subtitleTrack') {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 4, writable: true },
    currentTime: { value: 21, writable: true },
    paused: { value: false },
  })
  const late: unknown[] = []
  video.addEventListener(SUBTITLE_LATE, (event) =>
    late.push((event as CustomEvent).detail),
  )
  const engine = {
    config: { ...Hls.DefaultConfig },
    media: video,
    subtitleTrack: 1,
  }
  const media = Object.assign(new EventTarget(), { engine })
  keepSubtitles(media as unknown as Parameters<typeof keepSubtitles>[0])
  const told = {
    onSuccess: vi.fn<() => void>(),
    onError: vi.fn<() => void>(),
    onTimeout: vi.fn<() => void>(),
  }
  const ask = () => {
    const { config } = engine
    const loader = new (config.pLoader ?? config.loader)(config)
    loader.load(
      {
        url: 'http://127.0.0.1/sub1.m3u8',
        responseType: 'text',
        type,
        id: 1,
      } as Parameters<typeof loader.load>[0],
      {
        loadPolicy: {
          maxTimeToFirstByteMs: 10_000,
          maxLoadTimeMs: 20_000,
          timeoutRetry: null,
          errorRetry: null,
        },
      } as Parameters<typeof loader.load>[1],
      told,
    )
    return loader
  }
  return { engine, video, late, told, ask }
}

test('asks for the list of a subtitle until it comes, and says that it is late', () => {
  const { ask, told, late, video } = asksPlaylist()
  ask()
  for (const status of [504, 502, 500, 504]) {
    asked.at(-1)!.answer(status)
    vi.advanceTimersByTime(1000)
  }
  // A seek asks for nothing else, and is no second wait.
  Object.assign(video, { currentTime: 200, readyState: 1 })
  vi.advanceTimersByTime(1000)
  Object.assign(video, { readyState: 4 })
  vi.advanceTimersByTime(10_000)
  expect(asked).toHaveLength(6)
  expect(asked[4]!.aborted).toBe(true)
  expect(told.onError).not.toHaveBeenCalled()
  expect(told.onTimeout).not.toHaveBeenCalled()
  expect(late).toEqual(['http_502'])
  asked.at(-1)!.answer(200)
  expect(told.onSuccess).toHaveBeenCalledOnce()
  // hls.js keeps no loader that is done, and does not destroy it.
  vi.advanceTimersByTime(20_000)
  expect(late).toHaveLength(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('says nothing of a list that came in time', () => {
  const { ask, late } = asksPlaylist()
  ask()
  asked[0]!.answer(200)
  vi.advanceTimersByTime(20_000)
  expect(late).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
})

test.each(['manifest', 'level', 'audioTrack'])(
  'leaves the %s playlist its errors',
  (type) => {
    const { ask, told, late } = asksPlaylist(type)
    ask()
    asked[0]!.answer(504)
    vi.advanceTimersByTime(20_000)
    expect(told.onError).toHaveBeenCalledOnce()
    ask()
    vi.advanceTimersByTime(20_000)
    expect(told.onTimeout).toHaveBeenCalledOnce()
    expect(asked).toHaveLength(2)
    expect(late).toEqual([])
  },
)

test('lets go of the list when hls.js asks for another track', () => {
  const { ask, late } = asksPlaylist()
  const loader = ask()
  asked[0]!.answer(504)
  loader.abort()
  vi.advanceTimersByTime(20_000)
  expect(asked).toHaveLength(1)
  expect(late).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
})

test('lets go of the list of a subtitle turned off, which hls.js does not', () => {
  const { ask, engine, late } = asksPlaylist()
  const loader = ask()
  asked[0]!.answer(504)
  engine.subtitleTrack = -1
  vi.advanceTimersByTime(20_000)
  expect(asked).toHaveLength(1)
  expect(late).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
  // hls.js ignores a second request while the first has its context.
  expect(loader.context).toBeNull()
})

test('uses the loader that hls.js has at each request, whoever set it and when', () => {
  const { ask, engine } = asksPlaylist('manifest')
  const { loader: Usual } = engine.config
  const seen: string[] = []
  engine.config.loader = class extends Usual {
    override load(...args: Parameters<InstanceType<typeof Usual>['load']>) {
      seen.push('later')
      super.load(...args)
    }
  }
  const prepare = vi.fn<Parameters<typeof raceEpisode>[1]>(() =>
    Promise.resolve(undefined),
  )
  raceEpisode(
    engine as unknown as Parameters<typeof raceEpisode>[0],
    prepare,
    () => {},
  )
  ask()
  ask()
  // The race is for the first playlist alone.
  expect(prepare).toHaveBeenCalledOnce()
  expect(seen).toEqual(['later', 'later'])
})

test.each([true, false])(
  'takes the 4K of the page over the first playlist only where it opens (%s)',
  async (opens) => {
    vi.stubGlobal('MediaSource', { isTypeSupported: () => opens })
    const { ask, engine, told } = asksPlaylist('manifest')
    const accept = vi.fn<Parameters<typeof raceEpisode>[2]>()
    const grant = { height: 2160, url: 'blob:4k', manifest: '#EXTM3U 4K' }
    raceEpisode(
      engine as unknown as Parameters<typeof raceEpisode>[0],
      () =>
        Promise.resolve(grant) as unknown as ReturnType<
          Parameters<typeof raceEpisode>[1]
        >,
      accept,
    )
    ask()
    await vi.advanceTimersByTimeAsync(0)
    expect(accept).toHaveBeenCalledTimes(opens ? 1 : 0)
    // Without it, the playlist under way goes on and is the one that plays.
    expect(asked[0]!.aborted).toBe(opens)
    asked[0]!.answer(200)
    await vi.advanceTimersByTimeAsync(0)
    expect(told.onSuccess).toHaveBeenCalledOnce()
  },
)

test('counts only a wait of two seconds in a row', () => {
  const { late, loader, video } = asks('subtitle')
  const plays = (readyState: number, ms: number) => {
    Object.assign(video, { readyState })
    vi.advanceTimersByTime(ms)
  }
  for (let i = 0; i < 5; i++) {
    plays(4, 1500)
    plays(2, 500)
  }
  expect(late).toEqual([])
  plays(3, 2000)
  expect(late).toHaveLength(1)
  loader.destroy()
})

test.each([404, 0])(
  'asks ever more rarely after %i: the session or the Motor may have ended',
  (status) => {
    const { told } = asks('subtitle')
    const count = () => {
      const before = asked.length
      for (let s = 0; s < 60; s++) {
        if (asked.at(-1)!.readyState < 4) asked.at(-1)!.answer(status)
        vi.advanceTimersByTime(1000)
      }
      return asked.length - before
    }
    expect(count()).toBeLessThanOrEqual(8)
    expect(count()).toBe(4) // one in 15 s
    // It is back: the next failure is a new one.
    asked.at(-1)!.answer(504)
    vi.advanceTimersByTime(1000)
    asked.at(-1)!.answer(200)
    expect(told.onSuccess).toHaveBeenCalledOnce()
  },
)

test('keeps an engine once, however often the player asks', () => {
  const { engine } = asksPlaylist()
  const { fLoader, pLoader } = engine.config
  const media = Object.assign(new EventTarget(), { engine })
  const over = keepSubtitles(
    media as unknown as Parameters<typeof keepSubtitles>[0],
  )
  media.dispatchEvent(new Event('loadstart'))
  over()
  expect(engine.config.fLoader).toBe(fLoader)
  expect(engine.config.pLoader).toBe(pLoader)
})
