// @vitest-environment happy-dom
// A link slower than the film, a source that dies and a Motor that stops
// (#6022).
import {
  askSegment,
  fragmentLoading,
  playlistReading,
  readBy,
} from '@filmes/finder/media-reading'
import {
  receiveFailures,
  type FailureReceiver,
} from '@filmes/finder/failure-report'
import type { StartReport } from '@filmes/finder/playback-start'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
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
  const state = { readyState, only, paused: false, at: 12 }
  Object.defineProperties(video, {
    readyState: { get: () => state.readyState },
    paused: { get: () => state.paused },
    currentTime: { get: () => state.at },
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
  const stopLoad = vi.fn<() => void>()
  const engine = {
    config: {
      loader: Loader,
      fragLoadPolicy: {
        default: { errorRetry: { maxNumRetry: 6 } },
      },
    },
    media: video,
    on: (_: string, listener: typeof heard) => (heard = listener),
    off: () => (heard = undefined),
    startLoad,
    stopLoad,
  }
  readBy(
    video,
    playlistReading(video, () => ({ engine }) as never),
  )
  const owner = {
    only: () => state.only,
    startsAt: () => 0,
    hadItsTime: () => false,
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
    stopLoad,
    broke,
    release,
    /** The film played all it held. */
    dries: () => {
      state.readyState = 2
      video.dispatchEvent(new Event('waiting'))
    },
    pauses: (on: boolean) => {
      state.paused = on
      video.dispatchEvent(new Event(on ? 'pause' : 'play'))
    },
    /** hls.js gave up on a segment, with the last answer it had. */
    givesUp: (code?: number, details = 'fragLoadError') =>
      heard?.('hlsError', {
        fatal: true,
        details,
        frag: { type: 'main' },
        response: code === undefined ? undefined : { code },
      }),
    engine,
    /** How many tries hls.js has once a request for this `type` failed. */
    triesAfter: (type: string) => {
      new engine.config.loader().load(
        { frag: { type } } as never,
        { loadPolicy: {} } as never,
        { onError: () => {} } as never,
      )
      answer!.onError!({ code: 502 })
      return engine.config.fragLoadPolicy.default.errorRetry.maxNumRetry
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
    expect(owner.again).toHaveBeenLastCalledWith(true, reason)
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

it.each([
  ['another file may play', false],
  ['no listed file may play', true],
])(
  'with film in hand, the source is asked again after 2, 4 and 8 seconds (%s)',
  (_, only) => {
    const { state, owner, startLoad, broke, givesUp, segmentComes } = reader({
      readyState: 4,
      only,
    })
    for (const gap of [2000, 4000, 8000, 8000]) {
      startLoad.mockClear()
      givesUp(502)
      // What it holds plays on, and that is not the source.
      state.at += gap / 1000
      vi.advanceTimersByTime(gap - 1)
      expect(startLoad).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(startLoad).toHaveBeenCalledExactlyOnceWith(state.at)
    }
    segmentComes()
    expect(owner.lost).not.toHaveBeenCalled()
    expect(owner.again.mock.calls.filter(([on]) => on)).toEqual([])
    expect(broke).not.toHaveBeenCalled()
    // The next failure begins again.
    startLoad.mockClear()
    givesUp(502)
    vi.advanceTimersByTime(2000)
    expect(startLoad).toHaveBeenCalledOnce()
  },
)

it('the moment the film runs dry, another file is looked for', () => {
  const { owner, startLoad, stopLoad, broke, givesUp, dries, state } = reader({
    readyState: 4,
    only: false,
  })
  givesUp(504)
  vi.advanceTimersByTime(1000)
  dries()
  expect(owner.lost.mock.calls).toEqual([
    ['segment_timeout', 504, expect.any(Function)],
  ])
  expect(broke).toHaveBeenCalledOnce()
  // What was asked again meanwhile is let go.
  expect(stopLoad).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(60_000)
  expect(startLoad).not.toHaveBeenCalled()
  // None was found: the 2 minutes begin.
  state.only = true
  owner.lost.mock.calls[0]![2]!()
  expect(startLoad).toHaveBeenCalledOnce()
  givesUp(502)
  vi.advanceTimersByTime(100_000)
  givesUp(502)
  expect(owner.lost).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(31_000)
  givesUp(502)
  expect(owner.lost).toHaveBeenLastCalledWith('source_failed', 502, undefined)
})

it('a film that holds its first segment, and has yet to show it, is not out of film', () => {
  const { video, state, owner, startLoad, broke, givesUp, dries } = reader({
    readyState: 1,
    only: false,
  })
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 18 },
  })
  givesUp(502)
  expect(owner.lost).not.toHaveBeenCalled()
  vi.advanceTimersByTime(2000)
  expect(startLoad).toHaveBeenCalledOnce()
  expect(broke).not.toHaveBeenCalled()
  // It played, and ran dry.
  state.at = 18
  dries()
  expect(owner.lost).toHaveBeenCalledOnce()
})

/** Holds 3 seconds that the browser never plays. */
function holdsTooLittle(only: boolean) {
  const read = reader({ readyState: 2, only })
  Object.defineProperty(read.video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 15 },
  })
  /** The source fails each time it is asked, for this long. */
  const fails = (ms: number) => {
    for (let left = ms; left > 0; left -= 1000) {
      if (read.startLoad.mock.calls.length) {
        read.startLoad.mockClear()
        read.givesUp(502)
      }
      vi.advanceTimersByTime(1000)
    }
  }
  return { ...read, fails }
}

it('what it holds is too short to play: another file is looked for after 10 seconds', () => {
  const { owner, broke, givesUp, fails } = holdsTooLittle(false)
  givesUp(502)
  fails(9000)
  expect(owner.lost).not.toHaveBeenCalled()
  fails(2000)
  expect(owner.lost).toHaveBeenCalledExactlyOnceWith(
    'source_failed',
    502,
    expect.any(Function),
  )
  expect(broke).toHaveBeenCalledOnce()
})

it('what the only file holds is too short to play: it is told, and has its 2 minutes', () => {
  const { owner, givesUp, fails } = holdsTooLittle(true)
  givesUp(502)
  fails(11_000)
  expect(owner.again).toHaveBeenLastCalledWith(true, 'source_failed')
  fails(100_000)
  expect(owner.lost).not.toHaveBeenCalled()
  fails(20_000)
  expect(owner.lost).toHaveBeenCalledExactlyOnceWith(
    'source_failed',
    502,
    undefined,
  )
})

it('a stopped Motor ends a film that holds too little to play, but not while it is paused', () => {
  const { broke, givesUp, pauses } = holdsTooLittle(true)
  givesUp(0)
  expect(broke).not.toHaveBeenCalled()
  pauses(true)
  vi.advanceTimersByTime(60_000)
  expect(broke).not.toHaveBeenCalled()
  pauses(false)
  vi.advanceTimersByTime(11_000)
  expect(broke).toHaveBeenCalledOnce()
})

it('a seek inside what the film holds is not the end of it', () => {
  const { video, state, owner, startLoad, givesUp } = reader({
    readyState: 4,
    only: false,
  })
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 60 },
  })
  let seeking = true
  Object.defineProperty(video, 'seeking', { get: () => seeking })
  givesUp(502)
  state.at = 20
  state.readyState = 1
  video.dispatchEvent(new Event('seeking'))
  video.dispatchEvent(new Event('waiting'))
  expect(startLoad).not.toHaveBeenCalled()
  expect(owner.lost).not.toHaveBeenCalled()
  seeking = false
  state.at = 60
  video.dispatchEvent(new Event('waiting'))
  expect(owner.lost).toHaveBeenCalledOnce()
})

it('the 2 minutes of the only file begin when the film runs dry', () => {
  const { owner, givesUp, dries } = reader({ readyState: 4 })
  givesUp(502)
  vi.advanceTimersByTime(110_000)
  dries()
  expect(owner.again).toHaveBeenLastCalledWith(true, 'source_failed')
  givesUp(502)
  vi.advanceTimersByTime(110_000)
  givesUp(502)
  expect(owner.lost).not.toHaveBeenCalled()
  vi.advanceTimersByTime(11_000)
  givesUp(502)
  expect(owner.lost).toHaveBeenCalledOnce()
})

it('a pause holds the 2 minutes, and the source is asked when she plays', () => {
  const { owner, startLoad, givesUp, pauses } = reader()
  givesUp(502)
  vi.advanceTimersByTime(60_000)
  pauses(true)
  givesUp(502)
  vi.advanceTimersByTime(600_000)
  givesUp(502)
  expect(owner.lost).not.toHaveBeenCalled()
  // A film paused for long is not asked for until then.
  startLoad.mockClear()
  vi.advanceTimersByTime(600_000)
  expect(startLoad).not.toHaveBeenCalled()
  pauses(false)
  expect(startLoad).toHaveBeenCalledOnce()
  givesUp(502)
  vi.advanceTimersByTime(50_000)
  givesUp(502)
  expect(owner.lost).not.toHaveBeenCalled()
  vi.advanceTimersByTime(20_000)
  givesUp(502)
  expect(owner.lost).toHaveBeenCalledOnce()
})

it('a play asks at once, and only once', () => {
  const { startLoad, givesUp, pauses } = reader()
  givesUp(502)
  givesUp(502)
  givesUp(502)
  pauses(true)
  vi.advanceTimersByTime(1000)
  pauses(false)
  expect(startLoad).toHaveBeenCalledOnce()
  // That request has no answer yet: neither the timer nor she asks again.
  pauses(true)
  pauses(false)
  vi.advanceTimersByTime(30_000)
  expect(startLoad).toHaveBeenCalledOnce()
})

it('a search that ends once the player closed asks for nothing', () => {
  const { owner, startLoad, givesUp, release } = reader({ only: false })
  givesUp(502)
  release()
  owner.again.mockClear()
  owner.lost.mock.calls[0]![2]!()
  expect(startLoad).not.toHaveBeenCalled()
  expect(owner.again).not.toHaveBeenCalled()
})

it('she goes elsewhere before the film gets to what was lost', () => {
  const { video, state, startLoad, broke, givesUp } = reader({ readyState: 4 })
  givesUp(0)
  video.dispatchEvent(new Event('seeking'))
  expect(startLoad).toHaveBeenCalledExactlyOnceWith(12)
  state.readyState = 2
  video.dispatchEvent(new Event('waiting'))
  expect(broke).not.toHaveBeenCalled()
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

it('hls.js has no try of its own for the film, and its usual ones for a subtitle and an opening', () => {
  const { state, triesAfter } = reader()
  expect(triesAfter('main')).toBe(0)
  expect(triesAfter('subtitle')).toBe(6)
  state.readyState = 0
  expect(triesAfter('main')).toBe(6)
})

type Asked = {
  from?: number
  failedFiles?: string[]
  avoidAudio?: string
  expectedFile?: string
  links?: string[]
}
type More = {
  manual?: boolean
  still?: boolean
  closed?: boolean
  /** What the search for another file answers, once it does. */
  search?: Promise<Response>
  /** What a search in another language than hers answers. */
  another?: Promise<Response>
  /** One more file in the list, and what asking for it beside answers. */
  second?: Promise<Response>
  episode?: FilmPlayerProps['episode']
  profile?: Partial<FilmPlayerProps['profile']>
}
/** What the test has ready for this request, if any. */
function awaited(body: Asked, { search, another, second }: More) {
  if (body.expectedFile && second) return second
  if (body.avoidAudio && another) return another
  return body.from ? search : undefined
}
const refusal = (error: string) =>
  Response.json(
    { error },
    { status: { no_source: 404, forbidden: 403 }[error] ?? 503 },
  )
const listing = (second: boolean) =>
  ['1', '2'].slice(0, second ? 2 : 1).map((n) => ({
    next: Number(n),
    fileId: n.repeat(64),
    audio: ['pt-BR'],
  }))
/** A film the browser plays as it is, `remaining` files after it. */
async function plays(
  remaining: number,
  error = 'no_source',
  remux = false,
  more: More = {},
) {
  const asked: Asked[] = []
  const signals: AbortSignal[] = []
  const told: string[] = []
  const container = remux ? 'remux' : undefined
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (!url.endsWith('resolver')) {
      if (url.endsWith('desfecho')) told.push(init.body as string)
      return Response.json({ position: 0, revisions: [1] })
    }
    const body = JSON.parse(init.body as string) as Asked
    asked.push(body)
    if (body.from && init.signal) signals.push(init.signal)
    const answer = awaited(body, more)
    if (answer) return (await answer).clone()
    if (body.from && !more.manual) return refusal(error)
    const sourceDetails = listing(Boolean(more.second))
    return Response.json({
      next: 1,
      url: 'https://link.example/1',
      fileId: '1'.repeat(64),
      sources: sourceDetails.map((each) => each.next),
      audio: ['pt-BR'],
      linkId: 'link-1',
      sourceDetails,
      remaining,
      container,
      deliveryAttempt: '1'.repeat(32),
    })
  })
  const { result } = renderHook(() =>
    usePlayer(
      {
        ...film,
        episode: more.episode,
        profile: { ...film.profile, ...more.profile },
      },
      () => {},
    ),
  )
  await act(() => result.current.play(0, false, 'error', more.manual))
  const screen = filmingVideo()
  const { video } = screen
  const state = { readyState: more.closed ? 0 : more.still ? 3 : 4 }
  // Its first picture never comes: the Motor owes the segment.
  if (more.still) {
    screen.film.goes = screen.film.picture = false
    owes(video, 0.5)
  }
  Object.defineProperty(video, 'readyState', { get: () => state.readyState })
  const load = vi.spyOn(video, 'load')
  // A new load holds nothing of the film until it is read again.
  video.addEventListener('emptied', () => (state.readyState = 0))
  await act(async () => {
    result.current.attach(video)
    // The Motor has yet to answer with a playlist.
    if (more.closed) return
    result.current.loaded(video)
    await video.play()
    result.current.playingVideo(video)
  })
  if (!more.closed) await act(() => screen.run(5000))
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
    signals,
    told,
    /** She pauses the film, or plays it, and the page tells the player. */
    rests: (on: boolean) =>
      act(async () => {
        if (on) video.pause()
        else await video.play()
        result.current[on ? 'save' : 'started'](video)
      }),
    /** The film goes on for this long, as the browser tells it. */
    goesOn: async (ms: number) => {
      for (let left = ms; left > 0; left -= 1000) {
        await act(() => screen.run(1000))
        await act(async () => result.current.track(video))
      }
    },
    dry: () => {
      screen.film.goes = screen.film.picture = false
      state.readyState = 2
    },
    resumesInPlace: () => {
      state.readyState = 4
      screen.film.goes = screen.film.picture = true
      video.dispatchEvent(new Event('playing'))
    },
    /** The browser loaded the file again, and the film has yet to move. */
    opens: async () => {
      screen.film.goes = screen.film.picture = true
      state.readyState = 4
      await act(async () => result.current.loaded(video))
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

it.each([0, 2])(
  'the only file resumes after %i reloads and reports one play through its end',
  async (reloads) => {
    const {
      video,
      player,
      told,
      load,
      dry,
      run,
      goesOn,
      resumesInPlace,
      opens,
    } = await plays(0)
    await goesOn(15_000)
    const reports = () =>
      told.flatMap(
        (body) => (JSON.parse(body) as { start?: StartReport }).start ?? [],
      )
    const first = reports().at(-1)!
    expect(first.timeline).toBeDefined()
    dry()
    video.dispatchEvent(new Event('waiting'))
    for (let i = 0; i < 25 && !player.current.recovering; i++) await run(1000)
    expect(player.current.recovering).toBe(SAME_PLACE)
    if (reloads) {
      await run(50_000)
      await opens()
    }
    resumesInPlace()
    await run(3000)
    expect(player.current.recovering).toBe('')
    expect(load).toHaveBeenCalledTimes(reloads)
    video.pause()
    video.currentTime = 90
    await video.play()
    video.dispatchEvent(new Event('ended'))
    const last = reports().at(-1)!
    expect(last.id).toBe(first.id)
    expect(new Set(reports().map((report) => report.id))).toEqual(
      new Set([first.id]),
    )
    const events = last.timeline!.entries.map(({ type }) => type)
    expect(
      events.slice(events.indexOf('recovered') + 1, events.indexOf('pause')),
    ).toEqual(['conditions', 'conditions', 'conditions'])
    expect(events.filter((type) => type !== 'conditions')).toEqual([
      'started',
      'stage',
      'stage',
      'requested',
      'stage',
      'effective',
      'playing',
      'sound',
      'picture',
      'stage',
      'stall',
      'recovering',
      ...Array.from({ length: reloads }, () => 'retry'),
      'recovered',
      'pause',
      'seek',
      'resumed',
      'ended',
    ])
    const count = told.length
    video.pause()
    video.dispatchEvent(new Event('ended'))
    expect(told).toHaveLength(count)
  },
)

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
  // The source may refuse it before the player renders again.
  const only: boolean[] = []
  const goOn = vi.fn<() => void>(() => {
    only.push(player.current.segments.only())
  })
  const breaks = (again?: () => void) =>
    act(async () => {
      player.current.segments.lost('source_failed', 502, again)
      void player.current.mediaFailed(video, 1)
    })
  await breaks(goOn)
  expect(only).toEqual([true])
  expect(player.current.failure).toBeUndefined()
  expect(player.current.segments.only()).toBe(true)
  // Its 2 minutes are over.
  await breaks()
  expect(asked.filter(({ from }) => from)).toHaveLength(1)
  expect(player.current.failure?.message).toContain(
    'A fonte parou de mandar o vídeo.',
  )
})

it('a server that refuses the play ends it, and the file is not tried again', async () => {
  const { player, video, dry } = await plays(3, 'forbidden', true)
  dry()
  const goOn = vi.fn<() => void>()
  await act(async () => {
    player.current.segments.lost('source_failed', 502, goOn)
    void player.current.mediaFailed(video, 1)
  })
  expect(goOn).not.toHaveBeenCalled()
  expect(player.current.failure).toBeDefined()
})

it.each([0, 3])(
  'a film the Motor could not write ends with the disk, and no search (%i other files)',
  async (others) => {
    // With only some languages accepted, an end offers the others.
    const { player, video, asked, dry } = await plays(others, undefined, true, {
      profile: { onlyAudioLanguages: true },
    })
    dry()
    await act(async () => player.current.segments.again(true, 'not_written'))
    expect(player.current.recovering).toContain('não conseguiu gravar')
    await act(async () => player.current.segments.again(false))
    expect(player.current.recovering).toBe('')
    await act(async () => {
      player.current.segments.lost('not_written', 500)
      void player.current.mediaFailed(video, 1)
    })
    expect(asked).toHaveLength(1)
    expect(player.current.failure?.message).toContain('Libere espaço em disco')
    // Asked for again, the file is not among those that failed.
    await act(() => player.current.play(0))
    expect(asked.at(-1)).toMatchObject({ from: 0, failedFiles: [] })
  },
)

it.each(['motor_gone', 'session_gone'] as const)(
  'an engine of the Motor that starts again is said until the film goes on (%s)',
  async (reason) => {
    const send = vi.fn<FailureReceiver['send']>()
    const stop = receiveFailures({ leaves: async () => true, send })
    const { player, video, asked, dry } = await plays(3, undefined, true)
    dry()
    await act(async () => player.current.segments.again(true, reason))
    expect(player.current.recovering).toBe(
      'O Motor do filmes parou de responder. Tentando de novo do mesmo ponto.',
    )
    await act(async () => player.current.segments.again(false))
    expect(player.current.recovering).toBe('')
    expect(player.current.failure).toBeUndefined()
    expect(asked).toHaveLength(1)
    // What the page recovered from is in the report of a later failure.
    await act(async () => {
      player.current.segments.lost('not_written', 500)
      void player.current.mediaFailed(video, 1)
    })
    stop()
    expect(send.mock.lastCall![0].steps).toContainEqual(
      expect.objectContaining({ step: 'recovery', origin: reason }),
    )
  },
)

it.each([
  ['motor_gone', 0],
  ['not_written', 0],
  ['source_failed', 1],
] as const)(
  'only a source that failed counts against how the file arrives (%s)',
  async (reason, times) => {
    const { player, video, told, dry } = await plays(0, 'no_source', true)
    dry()
    await act(async () => {
      player.current.segments.lost(reason)
      void player.current.mediaFailed(video, 1)
    })
    const reports = told.map(
      (body) =>
        JSON.parse(body) as { deliveryResult?: string; start?: StartReport },
    )
    expect(
      reports.filter((body) => body.deliveryResult === 'failed'),
    ).toHaveLength(times)
    const snapshots = reports.flatMap(({ start }) => (start ? [start] : []))
    expect(
      snapshots.filter(
        ({ timeline }) => timeline?.entries.at(-1)?.type === 'failed',
      ),
    ).toHaveLength(1)
    expect(
      new Set(
        snapshots.map(
          ({ id, timeline }) => id + ':' + timeline?.entries.at(-1)?.order,
        ),
      ).size,
    ).toBe(snapshots.length)
  },
)

/** Its link broke: the browser says so, until `mended`. */
function breaksLink(video: HTMLVideoElement) {
  let broken: object | null = { code: 2 }
  Object.defineProperty(video, 'error', {
    get: () => broken,
    configurable: true,
  })
  return () => (broken = null)
}

it.each(['paused', 'taken back'])(
  'a film that opened again and is %s is not closed',
  async (how) => {
    const { player, video, load, goesOn, dry, opens, run } = await plays(0)
    await goesOn(90_000)
    dry()
    await run(20_000)
    const loads = load.mock.calls.length
    // Before the film gets past where it stopped.
    await opens()
    if (how === 'paused') video.pause()
    else video.currentTime = 5
    await run(150_000)
    expect(player.current.failure).toBeUndefined()
    expect(player.current.recovering).toBe('')
    expect(load).toHaveBeenCalledTimes(loads)
  },
)

it('a pause during the wait holds when the link returns', async () => {
  const { player, video, film: screen, dry, run } = await plays(0)
  dry()
  await run(20_000)
  await act(async () => {
    video.pause()
    player.current.save(video)
  })
  await act(async () => player.current.loaded(video))
  expect(screen.paused).toBe(true)
  expect(player.current.resumes()).toBe(false)
})

it('a pause holds the 2 minutes, and a play opens the file again', async () => {
  const { player, video, load, film: screen, rests, dry, run } = await plays(0)
  // The player itself leaves the element paused as it reads it again.
  video.addEventListener('emptied', () => (screen.paused = true))
  dry()
  await run(60_000)
  await rests(true)
  const loads = load.mock.calls.length
  await run(600_000)
  expect(player.current.failure).toBeUndefined()
  expect(load).toHaveBeenCalledTimes(loads)
  await rests(false)
  expect(load).toHaveBeenCalledTimes(loads + 1)
  screen.goes = false
  await run(50_000)
  expect(player.current.failure).toBeUndefined()
  await run(30_000)
  expect(player.current.failure?.mediaFailed).toBe(true)
})

it('another place she goes to during the wait has its own 2 minutes', async () => {
  const { player, video, dry, run } = await plays(0)
  dry()
  await run(100_000)
  let seeking = true
  Object.defineProperty(video, 'seeking', { get: () => seeking })
  // A new load ends the seek, and takes the element to the start.
  video.addEventListener('emptied', () => (seeking = false))
  video.currentTime = 900
  await run(100_000)
  expect(player.current.failure).toBeUndefined()
  expect(player.current.fileStart().time).toBe(900)
  await run(30_000)
  expect(player.current.failure?.mediaFailed).toBe(true)
})

it('a file that played on for a minute is looked beyond again', async () => {
  const { player, video, asked, flows, goesOn, run } = await plays(
    3,
    'unavailable',
  )
  const searches = () => asked.filter(({ from }) => from).length
  const breaks = async () => {
    const mended = breaksLink(video)
    await act(async () => void player.current.mediaFailed(video, 1))
    await run(3000)
    mended()
    await flows()
  }
  await breaks()
  const first = searches()
  expect(first).toBeGreaterThan(0)
  await breaks()
  expect(searches()).toBe(first)
  await goesOn(70_000)
  await breaks()
  expect(searches()).toBeGreaterThan(first)
  expect(player.current.failure).toBeUndefined()
})

it('a source that breaks after a few seconds of film every time ends in 10 minutes', async () => {
  const { player, dry, flows, run } = await plays(0)
  let minutes = 0
  while (!player.current.failure && minutes < 30) {
    dry()
    await run(58_000)
    if (!player.current.failure) await flows()
    minutes++
  }
  expect(minutes).toBeGreaterThan(8)
  expect(minutes).toBeLessThan(14)
  expect(player.current.failure?.message).toContain(
    'A fonte parou de mandar o vídeo.',
  )
})

it.each(['film', 'wait'])(
  'the time she pauses is not time of trying (in the %s)',
  async (pausedIn) => {
    const { player, rests, dry, flows, run } = await plays(0)
    for (let stop = 0; stop < 5; stop++) {
      dry()
      await run(58_000)
      await flows()
    }
    if (pausedIn === 'wait') {
      dry()
      await run(20_000)
    }
    await rests(true)
    await run(900_000)
    await rests(false)
    if (pausedIn === 'wait') await flows()
    dry()
    await run(30_000)
    expect(player.current.failure).toBeUndefined()
  },
)

it('a jump ahead is not film that the source gave', async () => {
  const { player, video, dry, flows, run } = await plays(0)
  let minutes = 0
  while (!player.current.failure && minutes < 30) {
    dry()
    await run(58_000)
    if (!player.current.failure) await flows()
    if (!player.current.failure) video.currentTime += 300
    await run(2000)
    minutes++
  }
  expect(minutes).toBeLessThan(14)
})

it('a new play does not end with what the last one lost', async () => {
  const { player, video, dry } = await plays(0)
  dry()
  await act(async () => {
    player.current.segments.lost('motor_gone')
    void player.current.mediaFailed(video, 1)
  })
  expect(player.current.failure?.message).toContain('O Motor do filmes parou')
  await act(() => player.current.play(0))
  await act(async () => void player.current.mediaFailed(video, 1))
  expect(player.current.failure).toBeDefined()
  expect(player.current.failure?.message).not.toContain('O Motor do filmes')
})

it('a file she picked by hand is waited for, though others are listed', async () => {
  const { player, asked, dry, run } = await plays(3, 'no_source', false, {
    manual: true,
  })
  const before = asked.length
  dry()
  await run(60_000)
  expect(player.current.segments.only()).toBe(true)
  expect(player.current.recovering).toBe(SAME_PLACE)
  expect(asked).toHaveLength(before)
})

it('a file that went on again is not one that this browser does not play', async () => {
  const { player, video, asked, dry, run } = await plays(3, 'no_source', true)
  const file = '1'.repeat(64)
  dry()
  await act(async () => {
    player.current.segments.lost('source_failed', 502, () => {})
    void player.current.mediaFailed(video, 1)
  })
  expect(asked.at(-1)?.failedFiles).toContain(file)
  // She asks for another file in its language, and there is none.
  await act(async () => void player.current.chooseSource(1, 'pt-BR'))
  await run(3000)
  expect(player.current.source?.fileId).toBe(file)
  expect(player.current.languageElsewhere).toBeUndefined()
})

/** The Motor owes the segment after the `ahead` seconds that `video` holds. */
function owes(video: HTMLVideoElement, ahead: number) {
  readBy(
    video,
    playlistReading(video, () => ({ engine: null }) as never),
  )
  const end = video.currentTime + ahead
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => end },
  })
  return askSegment(video, 'main')
}

it('says that the link is slow while the Motor works on what comes next', async () => {
  const { player, video, load, dry, run } = await plays(0, 'no_source', true)
  dry()
  owes(video, 0)
  await run(12_000)
  expect(player.current.recovering).toBe('')
  await run(8000)
  expect(player.current.recovering).toBe(
    'A fonte está lenta. O filme continua quando o próximo trecho chegar.',
  )
  await run(100_000)
  expect(player.current.failure).toBeUndefined()
  expect(load).not.toHaveBeenCalled()
  act(() => player.current.segments.again(false))
  expect(player.current.recovering).toBe('')
})

it('a film that stands still with more of it at hand is stuck, whatever the Motor owes', async () => {
  const { player, video, load, dry, run } = await plays(3, 'no_source', true)
  dry()
  owes(video, 30)
  await run(60_000)
  expect(player.current.recovering).not.toContain('A fonte está lenta')
  expect(load).toHaveBeenCalled()
})

it('a film whose first picture the Motor still owes is not opened again', async () => {
  const { player, load, run } = await plays(3, 'no_source', true, {
    still: true,
  })
  await run(60_000)
  expect(load).not.toHaveBeenCalled()
  expect(player.current.failure).toBeUndefined()
  expect(player.current.pending).toBe(false)
})

it('a film that a hung Motor does not open goes to another file after 30 seconds', async () => {
  const { player, asked, run } = await plays(3, 'no_source', true, {
    closed: true,
  })
  const searches = () => asked.filter(({ from }) => from).length
  await run(29_000)
  expect(searches()).toBe(0)
  await run(3000)
  expect(searches()).toBeGreaterThan(0)
  // None of them plays: it ends, and says why.
  expect(player.current.failure?.message).toContain(
    'O Motor do filmes parou de responder.',
  )
})

it('a film with no other file ends when a hung Motor does not open it', async () => {
  const { player, run } = await plays(0, 'no_source', true, { closed: true })
  await run(32_000)
  expect(player.current.pending).toBe(false)
  expect(player.current.failure?.message).toContain(
    'O Motor do filmes parou de responder.',
  )
})

/** A film whose playlist comes after 20 seconds, and that owes its first
 * segment from then on. */
async function opensSlowly(
  remaining: number,
  search?: Promise<Response>,
  episode?: FilmPlayerProps['episode'],
  more: Parameters<typeof plays>[3] = {},
) {
  const screen = await plays(remaining, 'no_source', true, {
    closed: true,
    search,
    episode,
    ...more,
  })
  const { video, asked, run } = screen
  readBy(
    video,
    playlistReading(video, () => null as never),
  )
  await run(20_000)
  fragmentLoading(video, { type: 'main', sn: 0 })
  return { ...screen, searches: () => asked.filter(({ from }) => from).length }
}

const EPISODE = {
  episodeId: 'tt9000102',
  season: 1,
  episode: 1,
  code: 'T1E1',
}
/** A search that takes 5 seconds to find nothing. */
const findsNothing = () =>
  new Promise<Response>((resolve) => {
    // From the moment that the search is made, 45 seconds into the opening.
    setTimeout(
      () => resolve(Response.json({ error: 'no_source' }, { status: 404 })),
      50_000,
    )
  })
const OPENINGS = [
  ['film', 'no other file', 0, undefined],
  ['film', 'a search that finds nothing', 3, undefined],
  ['episode', 'no other file', 0, EPISODE],
  ['episode', 'a search that finds nothing', 3, EPISODE],
] as const

it('an opening the disk refuses has 2 minutes and no search, and ends with the disk', async () => {
  const { player, searches, run } = await opensSlowly(3)
  await act(async () => player.current.segments.again(true, 'not_written'))
  await run(60_000)
  expect(player.current.recovering).toContain('não conseguiu gravar')
  expect(player.current.failure).toBeUndefined()
  await run(45_000)
  expect(player.current.failure?.message).toContain('Libere espaço em disco')
  expect(searches()).toBe(0)
})

it('an opening the disk refused for a while is slow as any other after that', async () => {
  const { player, searches, run } = await opensSlowly(3)
  await act(async () => {
    player.current.segments.again(true, 'not_written')
    player.current.segments.again(false)
  })
  await run(30_000)
  expect(searches()).toBe(1)
})

it.each(OPENINGS)(
  'a first segment after 70 seconds opens the %s, with %s',
  async (_, _why, left, episode) => {
    const { player, video, load, searches, run, flows } = await opensSlowly(
      left,
      findsNothing(),
      episode,
    )
    await run(24_000)
    expect(searches()).toBe(0)
    expect(player.current.recovering).toBe('')
    await run(26_000)
    expect(searches()).toBe(left ? 1 : 0)
    expect(player.current.failure).toBeUndefined()
    expect(player.current.pending).toBe(false)
    expect(player.current.recovering).toContain('A fonte está lenta')
    await flows()
    expect(video.paused).toBe(false)
    expect(player.current.recovering).toBe('')
    expect(load).not.toHaveBeenCalled()
    // Its time to open does not end it later.
    await run(60_000)
    expect(player.current.failure).toBeUndefined()
  },
)

it.each(OPENINGS)(
  'a first segment that never comes ends the %s after 2 minutes, with %s',
  async (_, _why, left, episode) => {
    const { player, run } = await opensSlowly(left, findsNothing(), episode)
    await run(98_000)
    expect(player.current.failure).toBeUndefined()
    await run(5000)
    expect(player.current.failure?.message).toContain(
      'A fonte parou de mandar o vídeo.',
    )
  },
)

it('a film paused as it opens is not closed until she plays it', async () => {
  const { player, rests, run } = await opensSlowly(0)
  await rests(true)
  await run(150_000)
  expect(player.current.failure).toBeUndefined()
  await rests(false)
  await run(3000)
  expect(player.current.failure?.mediaFailed).toBe(true)
})

it('a film that opens while another file is looked for ends the search', async () => {
  const answer = Promise.withResolvers<Response>()
  const { player, video, searches, run, flows } = await opensSlowly(
    3,
    answer.promise,
  )
  await run(28_000)
  expect(searches()).toBe(1)
  expect(player.current.pending).toBe(true)
  await flows()
  expect(player.current.pending).toBe(false)
  expect(player.current.recovering).toBe('')
  answer.resolve(
    Response.json({
      next: 2,
      url: 'https://link.example/2',
      fileId: '2'.repeat(64),
      remaining: 0,
    }),
  )
  await run(5000)
  expect(player.current.source?.url).toBe('https://link.example/1')
  expect(player.current.failure).toBeUndefined()
  expect(video.paused).toBe(false)
})

it('another file takes the place of one that opens too slowly', async () => {
  const { player, run } = await opensSlowly(
    1,
    Promise.resolve(
      Response.json({
        next: 2,
        url: 'https://link.example/2',
        fileId: '2'.repeat(64),
        audio: ['pt-BR'],
        container: 'remux',
        sources: [2],
        sourceDetails: [{ next: 2, fileId: '2'.repeat(64), audio: ['pt-BR'] }],
        remaining: 0,
      }),
    ),
  )
  await run(24_000)
  expect(player.current.source?.url).toBe('https://link.example/1')
  await run(4000)
  expect(player.current.source?.url).toBe('https://link.example/2')
})

/** The first segment comes broken, or not at all: the page hears an error. */
const breaks = (
  { player, video }: Awaited<ReturnType<typeof opensSlowly>>,
  why?: 'source_failed' | 'session_gone',
) =>
  act(async () => {
    if (why) player.current.segments.lost(why)
    void player.current.mediaFailed(video, 1)
  })

it.each([
  ['during', 'source_failed', 'A fonte parou de mandar o vídeo.'],
  ['during', 'session_gone', 'O Motor do filmes parou de responder.'],
  ['during', undefined, 'As tentativas automáticas terminaram.'],
  ['after', 'source_failed', 'A fonte parou de mandar o vídeo.'],
  ['after', undefined, 'As tentativas automáticas terminaram.'],
] as const)(
  'a slow opening that breaks %s the search ends with its reason (%s)',
  async (when, why, says) => {
    const answer = Promise.withResolvers<Response>()
    const nothing = Response.json({ error: 'no_source' }, { status: 404 })
    if (when === 'after') answer.resolve(nothing)
    const screen = await opensSlowly(3, answer.promise)
    await screen.run(28_000)
    const { player } = screen
    expect(player.current.pending).toBe(when === 'during')
    await breaks(screen, why)
    expect(player.current.pending).toBe(when === 'during')
    answer.resolve(nothing)
    await screen.run(2000)
    expect(player.current.failure?.message).toContain(says)
  },
)

it('the language she asks for during the search is not dropped as the film opens', async () => {
  const another = Promise.withResolvers<Response>()
  const { player, run, flows } = await opensSlowly(
    3,
    new Promise(() => {}),
    undefined,
    { another: another.promise },
  )
  await run(28_000)
  await act(async () => player.current.watchAnotherLanguage?.())
  await flows()
  expect(player.current.pending).toBe(true)
  another.resolve(
    Response.json({
      next: 2,
      url: 'https://link.example/2',
      fileId: '2'.repeat(64),
      audio: ['en'],
      container: 'remux',
      sources: [2],
      sourceDetails: [{ next: 2, fileId: '2'.repeat(64), audio: ['en'] }],
      remaining: 0,
    }),
  )
  await run(2000)
  expect(player.current.source?.url).toBe('https://link.example/2')
})

it.each([
  ['after a search that found nothing', false],
  ['during the search', true],
])(
  'a film that opened late, %s, is looked beyond again when its source dies',
  async (_, during) => {
    const answer = during ? new Promise<Response>(() => {}) : findsNothing()
    const screen = await opensSlowly(3, answer)
    await screen.run(during ? 28_000 : 45_000)
    await screen.flows()
    await screen.goesOn(60_000)
    expect(screen.searches()).toBe(1)
    expect(screen.player.current.segments.only()).toBe(false)
    screen.dry()
    await breaks(screen, 'source_failed')
    await screen.run(2000)
    expect(screen.searches()).toBe(2)
  },
)

it('an episode that opened during the search is looked beyond again when it stops', async () => {
  const screen = await opensSlowly(3, new Promise(() => {}), EPISODE)
  await screen.run(28_000)
  await screen.flows()
  await screen.goesOn(20_000)
  screen.dry()
  await screen.run(30_000)
  expect(screen.searches()).toBe(2)
})

it('a file she picked is waited for, and no other is looked for', async () => {
  const { player, asked, run } = await opensSlowly(3, undefined, undefined, {
    manual: true,
  })
  await run(60_000)
  expect(asked).toHaveLength(1)
  expect(player.current.failure).toBeUndefined()
  expect(player.current.recovering).toContain('A fonte está lenta')
})

it('a film paused at 45 seconds is looked beyond once she plays it', async () => {
  const { player, rests, searches, run } = await opensSlowly(3)
  await rests(true)
  await run(30_000)
  expect(searches()).toBe(0)
  await rests(false)
  await run(3000)
  expect(searches()).toBe(1)
  expect(player.current.recovering).toContain('A fonte está lenta')
})

it('a second file that opens slowly is not looked beyond', async () => {
  const { player, searches, run } = await opensSlowly(
    3,
    Promise.resolve(
      Response.json({
        next: 2,
        url: 'https://link.example/2',
        fileId: '2'.repeat(64),
        audio: ['pt-BR'],
        container: 'remux',
        sources: [2],
        sourceDetails: [{ next: 2, fileId: '2'.repeat(64), audio: ['pt-BR'] }],
        remaining: 2,
      }),
    ),
  )
  await run(28_000)
  expect(player.current.source?.url).toBe('https://link.example/2')
  const { video } = filmingVideo()
  Object.defineProperty(video, 'readyState', { get: () => 0 })
  await act(async () => void player.current.attach(video))
  readBy(
    video,
    playlistReading(video, () => null as never),
  )
  fragmentLoading(video, { type: 'main', sn: 0 })
  await run(60_000)
  expect(searches()).toBe(1)
  expect(player.current.recovering).toContain('A fonte está lenta')
})

it('a file left for last is still looked for', async () => {
  localStorage.setItem('finder:set-aside', '2'.repeat(64) + ' pt')
  const { searches, run } = await opensSlowly(0, undefined, undefined, {
    second: new Promise(() => {}),
  })
  await run(28_000)
  expect(searches()).toBe(1)
})

it('nothing of the search is left once the film opened', async () => {
  const { player, asked, signals, run, flows } = await opensSlowly(
    3,
    new Promise(() => {}),
  )
  await run(28_000)
  expect(signals.some((signal) => signal.aborted)).toBe(false)
  await flows()
  expect(signals.every((signal) => signal.aborted)).toBe(true)
  // Nor is the film among those that failed, when she asks again.
  await act(() => player.current.play(0))
  expect(asked.at(-1)).toMatchObject({ from: 0, links: [], failedFiles: [] })
})

it('a file that was getting ready beside the episode is not looked beyond once it opened', async () => {
  const second = Promise.withResolvers<Response>()
  const { player, asked, searches, run, flows } = await opensSlowly(
    3,
    undefined,
    EPISODE,
    { second: second.promise },
  )
  await run(28_000)
  // The search waits for that file.
  expect(asked.at(-1)?.expectedFile).toBeDefined()
  const before = searches()
  await flows()
  second.resolve(Response.json({ error: 'unavailable' }, { status: 503 }))
  await run(5000)
  expect(searches()).toBe(before)
  expect(player.current.source?.url).toBe('https://link.example/1')
})

it('a film that opened late is looked beyond once when it breaks, and not at each time it comes back', async () => {
  const { player, video, searches, run, flows, dry } = await opensSlowly(3)
  await run(28_000)
  const breaksAgain = async () => {
    await flows()
    await act(async () => player.current.playingVideo(video))
    dry()
    await act(async () => {
      player.current.segments.lost('source_failed', 502, () => {})
      void player.current.mediaFailed(video, 1)
    })
    await run(2000)
  }
  await breaksAgain()
  expect(searches()).toBe(2)
  await breaksAgain()
  expect(searches()).toBe(2)
})
