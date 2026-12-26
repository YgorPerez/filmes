// @vitest-environment happy-dom
// Ver aqui (#3767) in the site's player: it opens at the TV's place, and
// saves nothing until the TV let go of its own.
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

type Body = Record<string, unknown>
let places: Body[]
let saved: { position: number; revisions: number[] }
let down: boolean

beforeEach(() => {
  localStorage.clear()
  places = []
  saved = { position: 120_000, revisions: [4] }
  down = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Body
    if (url.endsWith('posicao')) {
      if (down) return new Response(null, { status: 503 })
      places.push(body)
      if (typeof body.position === 'number')
        saved = {
          position: body.position,
          revisions: [saved.revisions[0]! + 1],
        }
      return Response.json(saved)
    }
    if (!url.endsWith('resolver')) return Response.json({})
    return Response.json({
      url: 'https://link.example/a',
      next: 1,
      sources: [],
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The title's page as she arrives from the remote. */
async function arriving() {
  let letGo!: () => void
  const place = [754_000]
  const fromTv = {
    take: vi.fn<() => number | undefined>(() => place.shift()),
    shown: vi.fn<() => Promise<void>>(
      () => new Promise<void>((resolve) => (letGo = resolve)),
    ),
    gaveUp: vi.fn<() => void>(),
  }
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 0, writable: true },
    duration: { value: 6000 },
  })
  const { result, unmount } = renderHook(() =>
    usePlayer({ ...film, resumeNow: true, fromTv }, () => {}),
  )
  await waitFor(() => expect(result.current.source).toBeDefined())
  return {
    fromTv,
    video,
    unmount,
    player: () => result.current,
    letGo: () => act(async () => letGo()),
    show: () =>
      act(async () => {
        result.current.attach(video)
        Object.assign(video, { readyState: 4 })
        result.current.loaded(video)
        result.current.recovered()
      }),
    /** She pauses at `seconds`. */
    pause: (seconds: number) =>
      act(async () => {
        video.currentTime = seconds
        result.current.save(video)
      }),
  }
}

it('opens at the TV place, tells it at the first picture, and saves once it let go', async () => {
  const { fromTv, video, show, letGo, pause } = await arriving()
  expect(fromTv.shown).not.toHaveBeenCalled()
  await show()
  expect(video.currentTime).toBe(754)
  expect(fromTv.shown).toHaveBeenCalledOnce()
  await pause(760)
  expect(places).toEqual([])
  // The TV saved its own last.
  saved = { position: 770_000, revisions: [5] }
  await letGo()
  // Its place moves nobody here.
  expect(video.currentTime).toBe(760)
  await pause(780)
  expect(places.at(-1)).toMatchObject({ position: 780_000, revisions: [5] })
  expect(fromTv.gaveUp).not.toHaveBeenCalled()
})

it('a place that cannot be read then is read again, and the film goes on', async () => {
  const { show, letGo, pause, player } = await arriving()
  await show()
  vi.useFakeTimers()
  down = true
  await letGo()
  await pause(780)
  expect(places).toEqual([])
  expect(player().failure).toBeUndefined()
  down = false
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  await pause(790)
  expect(places.at(-1)).toMatchObject({ position: 790_000, revisions: [4] })
})

it('closed before the picture, the TV goes on, and the next play here is as always', async () => {
  const { fromTv, video, player, show } = await arriving()
  await act(async () => player().leave())
  expect(fromTv.gaveUp).toHaveBeenCalledOnce()
  expect(fromTv.shown).not.toHaveBeenCalled()
  expect(places).toEqual([])
  await act(() => player().play(0))
  await show()
  expect(video.currentTime).toBe(120)
  expect(fromTv.shown).not.toHaveBeenCalled()
})

it('leaving the page before the picture is giving up too', async () => {
  const { fromTv, unmount } = await arriving()
  unmount()
  expect(fromTv.gaveUp).toHaveBeenCalledOnce()
  expect(places).toEqual([])
})
