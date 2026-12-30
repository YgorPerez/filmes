// @vitest-environment happy-dom
// When the player gives up a source whose picture stands still (#3726).
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { filmingVideo } from './filming-video.fixture'
import { film } from './film-props.fixture'

const HASH = 'a'.repeat(40)
const AGAIN = 'Sem progresso. Tentando a mesma fonte novamente.'
/** The source is a torrent, which the Motor on this computer plays. */
let torrent: boolean
/** Bytes a second the Motor gets of it. */
let speed: number

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  localStorage.clear()
  torrent = false
  speed = 0
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace('http://127.0.0.1:11471/', '')
    if (path === 'filmes')
      return Response.json({ service: 'filmes-motor', ready: true })
    if (path === HASH + '/create') return Response.json({ files: [{}] })
    if (path === HASH + '/stats.json')
      return Response.json({ peers: 3, downloadSpeed: speed })
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    return Response.json({
      next: 1,
      fileId: 'f'.repeat(64),
      sources: [1, 2],
      audio: ['pt-BR'],
      ...(torrent
        ? { torrent: { infoHash: HASH, fileIdx: 0, trackers: [] } }
        : { url: 'https://link.example/1' }),
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each(['ja', 'en'])(
  'after the retry, only the original plays without subtitles (%s)',
  async (language) => {
    const profile = {
      ...film.profile,
      preferredAudioLanguage: 'original',
      audioLanguages: ['original'],
      onlyAudioLanguages: true,
    }
    let requests = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.endsWith('resolver'))
        return Response.json({ position: 90_000, revisions: [1] })
      const next = ++requests
      if (next > 2)
        return Response.json({ error: 'no_source' }, { status: 404 })
      return Response.json({
        next,
        url: 'https://link.example/' + next,
        fileId: String(next).repeat(64),
        sources: [1, 2],
        originalAudio: ['ja'],
        audio: [next === 1 ? 'ja' : language],
        remaining: 2 - next,
      })
    })
    const { result } = renderHook(() =>
      usePlayer({ ...film, profile }, () => {}),
    )
    await act(() => result.current.play(0))
    const screen = filmingVideo()
    screen.film.picture = false
    const load = vi.spyOn(screen.video, 'load')
    await act(async () => {
      result.current.attach(screen.video)
      result.current.loaded(screen.video)
      await screen.video.play()
    })
    await act(() => screen.run(16_000))
    expect(result.current.fileStart().time).toBe(90)
    await act(async () => result.current.loaded(screen.video))
    await act(() => screen.run(16_000))
    expect(load).toHaveBeenCalledTimes(1)
    // A refused dub leaves one last query for language choices.
    expect(requests).toBe(language === 'ja' ? 2 : 3)
    expect(result.current.source?.next === 2).toBe(language === 'ja')
    expect(Boolean(result.current.failure?.mediaFailed)).toBe(language !== 'ja')
  },
)

it.each(['each', 'count', 'none'] as const)(
  'a 200 with advancing audio but no picture retries once (%s)',
  async (frames) => {
    const { result, unmount } = renderHook(() => usePlayer(film, () => {}))
    await act(() => result.current.play(0))
    const screen = filmingVideo({ frames })
    if (frames === 'none')
      Object.defineProperty(screen.video, 'videoWidth', { value: 0 })
    screen.film.picture = false
    const load = vi.spyOn(screen.video, 'load')
    await act(async () => {
      result.current.attach(screen.video)
      result.current.loaded(screen.video)
      await screen.video.play()
      result.current.playingVideo(screen.video)
    })
    await act(() => screen.run(16_000))
    expect(load).toHaveBeenCalledTimes(1)
    expect(result.current.recovering).toBe(AGAIN)
    unmount()
    await screen.run(20_000)
    expect(load).toHaveBeenCalledTimes(1)
  },
)

it('a byte and growing cache cannot stand in for the first picture', async () => {
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const { video, film: media } = filmingVideo()
  media.goes = media.picture = false
  const load = vi.spyOn(video, 'load')
  let end = 4
  Object.defineProperties(video, {
    readyState: { value: 2 },
    buffered: { value: { length: 1, start: () => 0, end: () => end } },
  })
  await act(async () => {
    result.current.attach(video)
    await video.play()
  })
  for (let i = 0; i < 16; i++) {
    end++
    await act(() => vi.advanceTimersByTimeAsync(1000))
  }
  expect(load).toHaveBeenCalledTimes(1)
})

it('a paused start and a delayed second frame do not spend a retry', async () => {
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  const screen = filmingVideo()
  const load = vi.spyOn(screen.video, 'load')
  await act(async () => void result.current.attach(screen.video))
  await act(() => screen.run(20_000))
  await act(() => screen.video.play())
  await act(() => screen.run(50))
  screen.film.picture = false
  await act(() => screen.run(13_000))
  screen.film.picture = true
  await act(() => screen.run(4000))
  expect(load).not.toHaveBeenCalled()
})

/** The film stands still at 300 s, holding `ranges`. */
async function standsStill(ranges: [number, number][]) {
  const said: string[] = []
  const { result } = renderHook(() => {
    const player = usePlayer(film, () => {})
    if (player.recovering) said.push(player.recovering)
    return player
  })
  await act(async () => {
    void result.current.play(0)
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(result.current.source).toBeDefined()
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 1 },
    paused: { value: false },
    currentTime: { writable: true, value: 300 },
    buffered: {
      get: () => ({
        length: ranges.length,
        start: (index: number) => ranges[index]![0],
        end: (index: number) => ranges[index]![1],
      }),
    },
    textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
  })
  await act(async () => void result.current.attach(video))
  said.length = 0
  return {
    ranges,
    pass: (ms: number) =>
      act(async () => void (await vi.advanceTimersByTimeAsync(ms))),
    /** The first thing it said of the source since. */
    says: () => said[0],
  }
}

it('after a jump back, film that arrives at the new place keeps the source, whatever is held further on', async () => {
  const { ranges, pass, says } = await standsStill([
    [0, 20],
    [600, 700],
  ])
  await pass(10_000)
  // From the key frame before the place, a little at a time.
  const arriving: [number, number] = [290, 291]
  ranges.splice(1, 0, arriving)
  for (let end = 292; end < 298; end++) {
    await pass(10_000)
    arriving[1] = end
  }
  expect(says()).toBeUndefined()
  await pass(16_000)
  expect(says()).toBe(AGAIN)
})

it('a link that gives nothing after a jump is tried again after 15 seconds', async () => {
  const { pass, says } = await standsStill([[600, 700]])
  await pass(14_000)
  expect(says()).toBeUndefined()
  await pass(2000)
  expect(says()).toBe(AGAIN)
})

it('a torrent that still receives the part she jumped to has up to 40 seconds', async () => {
  torrent = true
  speed = 500_000
  localStorage.setItem('finder-motor', '1')
  const { pass, says } = await standsStill([[600, 700]])
  await pass(38_000)
  expect(says()).toBeUndefined()
  await pass(4000)
  expect(says()).toBe(AGAIN)
})

it('a torrent that hardly receives anything is tried again after 15 seconds', async () => {
  torrent = true
  speed = 2000
  localStorage.setItem('finder-motor', '1')
  const { pass, says } = await standsStill([[600, 700]])
  await pass(17_000)
  expect(says()).toBe(AGAIN)
})
