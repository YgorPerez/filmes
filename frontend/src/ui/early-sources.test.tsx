// @vitest-environment happy-dom
// A title's page asks for the list of its main button once it is open for 1 s,
// before the tap (#3241).
import {
  useEarlySources,
  usePlayer,
  type FilmPlayerProps,
} from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

type Asked = { url: string; body: Record<string, unknown>; signal: AbortSignal }

let lists: Asked[]
let plays: Asked[]
let told: Record<string, unknown>[]
let list: PromiseWithResolvers<Response>

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  lists = []
  plays = []
  told = []
  list = Promise.withResolvers()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Asked['body']
    if (url.endsWith('desfecho')) told.push(body)
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const asked = { url, body, signal: init.signal! }
    if (body.list) {
      lists.push(asked)
      return list.promise
    }
    plays.push(asked)
    return Response.json({
      url: 'https://link.example/1',
      next: 1,
      sources: [1],
      audio: ['pt-BR'],
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

/** The page of a title, with its player as the site mounts them. */
const page = (props: FilmPlayerProps = film) =>
  renderHook(
    (now: { props?: FilmPlayerProps }) => {
      const player = usePlayer(now.props ?? film, () => {})
      const playing = player.pending || player.source !== undefined
      useEarlySources(now.props, playing)
      return player
    },
    { initialProps: { props } as { props?: FilmPlayerProps } },
  )

it('asks once, for the list alone, when the page is open for 1 s', async () => {
  page()
  await pass(999)
  expect(lists).toHaveLength(0)
  await pass(1)
  await pass(60_000)
  expect(plays).toHaveLength(0)
  expect(lists).toHaveLength(1)
  expect(lists[0]).toMatchObject({
    url: '/api/tv/resolver',
    body: {
      household: 'home',
      film: 'tt9000101',
      attendees: ['bruno'],
      list: true,
      browser: true,
      audio: 'pt-BR',
      maxResolution: 1080,
    },
  })
  // No play is part of it: the server numbers and times it as the app's.
  expect(lists[0]!.body).not.toHaveProperty('step')
})

it('asks nothing of a page left before 1 s', async () => {
  const { unmount } = page()
  await pass(999)
  unmount()
  await pass(5000)
  expect(lists).toHaveLength(0)
})

it('leaving later cancels the list', async () => {
  const { unmount } = page()
  await pass(1000)
  expect(lists[0]!.signal.aborted).toBe(false)
  unmount()
  expect(lists[0]!.signal.aborted).toBe(true)
})

it('asks nothing when she tapped before 1 s', async () => {
  const { result } = page()
  await pass(500)
  await act(() => result.current.play(0))
  await pass(5000)
  expect(plays).toHaveLength(1)
  expect(lists).toHaveLength(0)
})

it('asks nothing where nothing plays', async () => {
  const { rerender } = page()
  rerender({ props: undefined })
  await pass(5000)
  expect(lists).toHaveLength(0)
})

it('a tap while the list is on its way plays at once, and is timed from the tap', async () => {
  const { result, unmount } = page()
  await pass(4000)
  await act(() => result.current.play(0))
  expect(result.current.source).toMatchObject({ next: 1 })
  expect(lists[0]!.signal.aborted).toBe(false)
  await pass(300)
  unmount()
  const stages = told.map((t) => t.stages).find(Boolean)
  expect(stages).toMatchObject({ list: 0, left: 300 })
})

it('a list that fails says nothing', async () => {
  const { result } = page()
  await pass(1000)
  await act(async () =>
    list.resolve(Response.json({ error: 'playback_terms' }, { status: 403 })),
  )
  expect(result.current.failure).toBeUndefined()
  await act(() => result.current.play(0))
  expect(result.current.source).toMatchObject({ next: 1 })
})

it('another episode for the main button gives up the first and asks for its own', async () => {
  const episode = (episodeId: string, number: number) => ({
    ...film,
    idle: true,
    episode: { episodeId, season: 1, episode: number, code: 'T1E' + number },
  })
  const { rerender } = page(episode('tt1', 1))
  await pass(1000)
  rerender({ props: episode('tt2', 2) })
  expect(lists[0]!.signal.aborted).toBe(true)
  await pass(1000)
  expect(lists.map((l) => l.body.episodeId)).toEqual(['tt1', 'tt2'])
  // Drawn again with the same title, it asks nothing more.
  rerender({ props: episode('tt2', 2) })
  await pass(5000)
  expect(lists).toHaveLength(2)
})
