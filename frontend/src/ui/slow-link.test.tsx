// @vitest-environment happy-dom
// A link slower than the film, a source that dies and a Motor that stops
// (#6022).
import { playlistReading, readBy } from '@filmes/finder/media-reading'
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { guardSegments, type SegmentOwner } from './episode-loader'
import { film } from './film-props.fixture'
import { filmingVideo } from './filming-video.fixture'

const SAME_PLACE =
  'A fonte parou de responder. Tentando de novo do mesmo ponto.'

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  localStorage.clear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** hls.js on a film at 12 s, holding nothing more unless `readyState` says so. */
function reader({ only = true, readyState = 2 } = {}) {
  const video = document.createElement('video')
  const state = { readyState }
  Object.defineProperties(video, {
    readyState: { get: () => state.readyState },
    currentTime: { value: 12 },
  })
  let heard: ((name: string, data: object) => void) | undefined
  let answer:
    | { onSuccess: () => void; onError?: (error: { code: number }) => void }
    | undefined
  class Loader {
    load(_context: object, _options: object, callbacks: typeof answer) {
      answer = callbacks
    }
    abort() {}
    destroy() {}
  }
  const startLoad = vi.fn<(at: number) => void>()
  const engine = {
    config: {
      loader: Loader,
      fragLoadPolicy: {
        default: { errorRetry: {} as { shouldRetry?: () => boolean } },
      },
    },
    media: video,
    on: (_: string, listener: typeof heard) => (heard = listener),
    off: () => (heard = undefined),
    startLoad,
  }
  readBy(
    video,
    playlistReading(video, () => ({ engine }) as never),
  )
  const owner = {
    only: () => only,
    again: vi.fn<SegmentOwner['again']>(),
    lost: vi.fn<SegmentOwner['lost']>(),
  }
  const broke = vi.fn<() => void>()
  video.addEventListener('error', broke)
  const release = guardSegments(engine as never, owner)
  return {
    video,
    state,
    owner,
    startLoad,
    broke,
    release,
    /** hls.js gave up on a segment, with the last answer it had. */
    givesUp: (code?: number, details = 'fragLoadError') =>
      heard?.('hlsError', {
        fatal: true,
        details,
        frag: {},
        response: code === undefined ? undefined : { code },
      }),
    engine,
    /** What hls.js decides as a request for this `type` answers `code`. */
    fails: (type: string, code: number, decides: () => boolean) => {
      let decided: boolean | undefined
      new engine.config.loader().load(
        { frag: { type } } as never,
        { loadPolicy: {} } as never,
        { onError: () => (decided = decides()) } as never,
      )
      answer!.onError!({ code })
      return decided
    },
    segmentComes: () => {
      new engine.config.loader().load(
        { frag: { type: 'main' } } as never,
        { loadPolicy: {} } as never,
        { onSuccess: () => {} } as never,
      )
      answer!.onSuccess()
    },
  }
}

it.each([
  [502, 'source_failed'],
  [504, 'segment_timeout'],
])(
  'the only file is asked for the same place again for 2 minutes (%i)',
  (code, reason) => {
    const { owner, startLoad, broke, givesUp } = reader()
    let rounds = 0
    while (!owner.lost.mock.calls.length) {
      givesUp(code)
      vi.advanceTimersByTime(31_000)
      rounds++
    }
    expect(rounds).toBe(5)
    expect(startLoad.mock.calls).toEqual([[12], [12], [12], [12]])
    expect(owner.again).toHaveBeenLastCalledWith(true)
    // Its 2 minutes were given: it does not offer to go on.
    expect(owner.lost.mock.calls).toEqual([[reason, code, undefined]])
    expect(broke).toHaveBeenCalledOnce()
  },
)

it('a source that comes back has its 2 minutes again', () => {
  const { owner, broke, givesUp, segmentComes } = reader()
  givesUp(502)
  vi.advanceTimersByTime(100_000)
  segmentComes()
  expect(owner.again).toHaveBeenLastCalledWith(false)
  givesUp(502)
  vi.advanceTimersByTime(100_000)
  givesUp(502)
  expect(owner.lost).not.toHaveBeenCalled()
  expect(broke).not.toHaveBeenCalled()
})

it('another file may take the place of a dead source at once', () => {
  const { owner, startLoad, broke, givesUp } = reader({ only: false })
  givesUp(502)
  vi.advanceTimersByTime(5000)
  expect(startLoad).not.toHaveBeenCalled()
  expect(owner.lost).toHaveBeenCalledWith(
    'source_failed',
    502,
    expect.any(Function),
  )
  expect(broke).toHaveBeenCalledOnce()
})

it.each([
  ['motor_gone', 0, 'fragLoadError'],
  ['session_gone', 404, 'fragLoadError'],
  ['motor_silent', undefined, 'fragLoadTimeOut'],
  ['unreadable', undefined, 'fragParsingError'],
])('does not ask again after %s', (reason, code, details) => {
  const { owner, startLoad, broke, givesUp } = reader()
  givesUp(code, details)
  vi.advanceTimersByTime(5000)
  expect(startLoad).not.toHaveBeenCalled()
  expect(owner.lost).toHaveBeenCalledWith(reason, code || undefined, undefined)
  expect(broke).toHaveBeenCalledOnce()
})

it('the film plays what it holds before it breaks', () => {
  const { video, state, owner, broke, givesUp } = reader({ readyState: 4 })
  givesUp(0)
  expect(owner.lost).toHaveBeenCalledOnce()
  expect(broke).not.toHaveBeenCalled()
  state.readyState = 2
  video.dispatchEvent(new Event('waiting'))
  expect(broke).toHaveBeenCalledOnce()
})

it('says nothing, and breaks nothing, once the player let it go', () => {
  const { video, startLoad, broke, givesUp, release } = reader({
    readyState: 4,
  })
  givesUp(502)
  release()
  vi.advanceTimersByTime(5000)
  video.dispatchEvent(new Event('waiting'))
  expect(startLoad).not.toHaveBeenCalled()
  expect(broke).not.toHaveBeenCalled()
})

it('a segment the Motor gave up on is not asked for at once, and a subtitle keeps its tries', () => {
  const shouldRetry = vi.fn<() => boolean>()
  const { engine, fails } = reader()
  const asksAgain = () =>
    engine.config.fragLoadPolicy.default.errorRetry!.shouldRetry!(
      ...([{}, 0, false, undefined, true] as never as Parameters<
        typeof shouldRetry
      >),
    )
  expect(fails('main', 502, asksAgain)).toBe(true)
  expect(fails('main', 504, asksAgain)).toBe(false)
  expect(fails('subtitle', 504, asksAgain)).toBe(true)
})

/** A film the browser plays as it is, `remaining` files after it. */
async function plays(remaining: number, error = 'no_source', remux = false) {
  const asked: { from?: number }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init?.body as string) as { from?: number }
    asked.push(body)
    if (body.from)
      return Response.json(
        { error },
        { status: error === 'no_source' ? 404 : 503 },
      )
    return Response.json({
      next: 1,
      url: 'https://link.example/1',
      fileId: '1'.repeat(64),
      sources: [1],
      audio: ['pt-BR'],
      remaining,
      ...(remux && { container: 'remux' }),
    })
  })
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const screen = filmingVideo()
  const { video } = screen
  const state = { readyState: 4 }
  Object.defineProperty(video, 'readyState', { get: () => state.readyState })
  const load = vi.spyOn(video, 'load')
  // A new load holds nothing of the film until it is read again.
  video.addEventListener('emptied', () => (state.readyState = 0))
  await act(async () => {
    result.current.attach(video)
    result.current.loaded(video)
    await video.play()
    result.current.playingVideo(video)
  })
  await act(() => screen.run(5000))
  return {
    ...screen,
    /** In steps, for what the player sets on the way to take effect. */
    run: async (ms: number) => {
      for (let left = ms; left > 0; left -= 1000)
        await act(() => screen.run(Math.min(left, 1000)))
    },
    player: result,
    load,
    asked,
    dry: () => {
      screen.film.goes = screen.film.picture = false
      state.readyState = 2
    },
    /** The browser loaded the file again, and the film goes on. */
    flows: async () => {
      screen.film.goes = screen.film.picture = true
      state.readyState = 4
      await act(async () => result.current.loaded(video))
      await act(() => screen.run(5000))
      await act(async () => result.current.track(video))
    },
  }
}

it('the only file, played as it is, is waited for 2 minutes', async () => {
  const { player, load, dry, run } = await plays(0)
  dry()
  await run(114_000)
  expect(player.current.failure).toBeUndefined()
  expect(player.current.recovering).toBe(SAME_PLACE)
  // Each new request throws away what was on its way.
  expect(load).toHaveBeenCalledTimes(3)
  await run(16_000)
  expect(player.current.failure?.mediaFailed).toBe(true)
})

it('a film that went on has its 2 minutes again', async () => {
  const { player, dry, flows, run } = await plays(0)
  for (let stop = 0; stop < 3; stop++) {
    dry()
    await run(100_000)
    await flows()
  }
  expect(player.current.failure).toBeUndefined()
})

it('a search that finds no other file keeps the one it has', async () => {
  const { player, asked, dry, flows, run } = await plays(1)
  dry()
  await run(60_000)
  expect(asked.filter(({ from }) => from)).toHaveLength(1)
  expect(player.current.failure).toBeUndefined()
  expect(player.current.pending).toBe(false)
  expect(player.current.source?.next).toBe(1)
  await flows()
  expect(player.current.failure).toBeUndefined()
})

it.each([
  ['motor_gone', 'O Motor do filmes parou de responder.'],
  ['source_failed', 'A fonte parou de mandar o vídeo.'],
] as const)('ends with its own reason (%s)', async (reason, says) => {
  const { player, video, dry } = await plays(0)
  dry()
  await act(async () => {
    player.current.segments.lost(reason)
    void player.current.mediaFailed(video, 1)
  })
  expect(player.current.failure?.message).toContain(says)
})

it.each(['no_source', 'unavailable'])(
  'a file whose link broke is opened again when the search answers %s, once',
  async (error) => {
    const { player, video, load, asked, flows, run } = await plays(3, error)
    let broken: object | null = { code: 2 }
    Object.defineProperty(video, 'error', { get: () => broken })
    const breaks = () =>
      act(async () => void player.current.mediaFailed(video, 1))
    await breaks()
    await run(1000)
    const searches = asked.filter(({ from }) => from).length
    expect(player.current.failure).toBeUndefined()
    expect(player.current.recovering).toBe(SAME_PLACE)
    await run(3000)
    expect(load).toHaveBeenCalledTimes(1)
    // It is refused again: no new search.
    await breaks()
    await run(1000)
    expect(asked.filter(({ from }) => from)).toHaveLength(searches)
    broken = null
    await flows()
    await run(5000)
    expect(player.current.recovering).toBe('')
    expect(player.current.failure).toBeUndefined()
  },
)

it('through the Motor, a search that finds nothing goes on from the same place', async () => {
  const { player, video, asked, dry } = await plays(3, 'no_source', true)
  dry()
  const goOn = vi.fn<() => void>()
  const breaks = (again?: () => void) =>
    act(async () => {
      player.current.segments.lost('source_failed', 502, again)
      void player.current.mediaFailed(video, 1)
    })
  await breaks(goOn)
  expect(goOn).toHaveBeenCalledOnce()
  expect(player.current.failure).toBeUndefined()
  expect(player.current.segments.only()).toBe(true)
  // Its 2 minutes are over.
  await breaks()
  expect(asked.filter(({ from }) => from)).toHaveLength(1)
  expect(player.current.failure?.message).toContain(
    'A fonte parou de mandar o vídeo.',
  )
})
