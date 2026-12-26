// @vitest-environment happy-dom
// When the player gives up a source whose picture stands still (#3726).
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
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
