// @vitest-environment happy-dom
// The seek bar's frames, which the Motor on this computer makes (#1948): only
// once the film can spare the network, and kept across sources (#3726).
import {
  useKeptThumbnails,
  useSeekThumbnails,
} from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

const SHEET = 'http://127.0.0.1:11471/filmes/thumbnails'
/** The frames the Motor has of each file, by its address. */
let ready: Record<string, number[]>
let asked: string[]

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  localStorage.clear()
  localStorage.setItem('finder-motor', '1')
  ready = {}
  asked = []
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/filmes'))
      return Response.json({ service: 'filmes-motor', ready: true })
    const file = new URL(url).searchParams.get('src')!
    asked.push(file)
    const frames = ready[file] ?? []
    return Response.json({
      key: file,
      interval: 60,
      ready: frames,
      done: frames.length === 120,
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** An element at 1000 s of its film, with `ahead` seconds held. */
function playing(ahead: number) {
  const held = { ahead, readyState: 4, networkState: 2, duration: 7200 }
  const video = document.createElement('video')
  Object.defineProperties(video, {
    currentTime: { value: 1000 },
    duration: { get: () => held.duration },
    readyState: { get: () => held.readyState },
    networkState: { get: () => held.networkState },
    buffered: {
      get: () => ({
        length: 1,
        start: () => 990,
        end: () => 1000 + held.ahead,
      }),
    },
  })
  return { video, held }
}

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

type Play = { src: string; duration: number; title: string }
function bar(video: HTMLVideoElement, first: Partial<Play> = {}) {
  let play: Play = { src: 'A', duration: 7200, title: 'film', ...first }
  const { result, rerender } = renderHook(
    ({ src, duration, title }: Play) =>
      useSeekThumbnails(video, src, duration, useKeptThumbnails(title)),
    { initialProps: play },
  )
  return {
    plays: (next: Partial<Play>) => rerender((play = { ...play, ...next })),
    /** Whose frame is at each place, as "A0". */
    frames: () =>
      result.current.map(
        ({ url, startTime }) =>
          url.slice(SHEET.length + 1).split('/')[0]! + startTime,
      ),
  }
}

it('asks for no frame until the film has 20 seconds ahead', async () => {
  ready.A = [0, 60]
  const { video, held } = playing(15)
  const { frames } = bar(video)
  await pass(60_000)
  expect(asked).toEqual([])
  held.ahead = 21
  await pass(1000)
  expect(frames()).toEqual(['A0', 'A3600'])
})

it('a player that asks for nothing more counts as ahead, and one that waits does not', async () => {
  const { video, held } = playing(8)
  held.networkState = 1
  held.readyState = 2
  bar(video)
  await pass(10_000)
  expect(asked).toEqual([])
  held.readyState = 4
  await pass(1000)
  expect(asked).toEqual(['A'])
})

it('near the end, what is left of the film is enough', async () => {
  const { video, held } = playing(8)
  held.duration = 1008
  bar(video, { duration: 1008 })
  await pass(1000)
  expect(asked).toEqual(['A'])
})

it('another source of the same cut shows the frames she already had at once, and its own as they come', async () => {
  ready.A = [0, 30, 60]
  const { video, held } = playing(60)
  const { frames, plays } = bar(video)
  await pass(1000)
  held.ahead = 0
  plays({ src: 'B', duration: 7202 })
  expect(frames()).toEqual(['A0', 'A1800', 'A3600'])
  ready.B = [0, 45]
  held.ahead = 60
  await pass(1000)
  expect(frames()).toEqual(['B0', 'A1800', 'B2700', 'A3600'])
  // They outlive a second change.
  held.ahead = 0
  plays({ src: 'C', duration: 7201 })
  expect(frames()).toEqual(['B0', 'A1800', 'B2700', 'A3600'])
})

it.each<[string, Partial<Play>]>([
  ['a source of another duration', { duration: 7203 }],
  ['another title', { title: 'another' }],
])('%s shows none of them', async (_, next) => {
  ready.A = [0, 30]
  const { video, held } = playing(60)
  const { frames, plays } = bar(video)
  await pass(1000)
  held.ahead = 0
  plays({ src: 'B', ...next })
  expect(frames()).toEqual([])
})
