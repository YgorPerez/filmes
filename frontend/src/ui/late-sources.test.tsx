// @vitest-environment happy-dom
// A play starts from the first good file, and the files of the addons that
// answer later join its list (#3239).
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

const file = (next: number) => ({
  next,
  fileId: String(next).repeat(64),
  audio: ['pt-BR'],
})
const listing = (...numbers: number[]) => ({
  sources: numbers,
  sourceDetails: numbers.map(file),
})
const answer = (next: number, more?: true) => ({
  url: 'https://link.example/' + next,
  ...file(next),
  ...listing(1, 2),
  remaining: 101,
  more,
})

type Body = Record<string, unknown>
let asked: Body[]
let list: PromiseWithResolvers<Response>
let more: true | undefined

beforeEach(() => {
  localStorage.clear()
  asked = []
  list = Promise.withResolvers()
  more = true
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init.body as string) as Body
    asked.push(body)
    if (body.list) return list.promise
    return Response.json(answer(Number(body.from) + 1, more))
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = () => renderHook(() => usePlayer(film, () => {})).result

it('shows the late files in the list, and what plays goes on', async () => {
  const player = open()
  await act(() => player.current.play(0))
  expect(player.current.source).toMatchObject({ next: 1, sources: [1, 2] })
  expect(player.current.pending).toBe(false)
  expect(asked).toHaveLength(2)
  // The same question, for the list alone: the server numbers it alike.
  const { list: only, ...rest } = asked[1]!
  expect(only).toBe(true)
  expect(rest).toEqual(asked[0])
  await act(async () => list.resolve(Response.json(listing(3, 1, 2))))
  expect(player.current.source).toMatchObject({
    url: 'https://link.example/1',
    next: 1,
    sources: [3, 1, 2],
  })
})

it('leaves the player alone when the rest does not come', async () => {
  const player = open()
  await act(() => player.current.play(0))
  await act(async () => list.reject(new TypeError('offline')))
  expect(player.current.failure).toBeUndefined()
  expect(player.current.source).toMatchObject({ next: 1, sources: [1, 2] })
})

it('a list for the file she left says nothing of the next one', async () => {
  const player = open()
  await act(() => player.current.play(0))
  more = undefined
  await act(async () => {
    void player.current.play(0)
  })
  await act(async () => list.resolve(Response.json(listing(7))))
  expect(player.current.source?.sources).toEqual([1, 2])
})

it('asks nothing more of a whole list', async () => {
  more = undefined
  const player = open()
  await act(() => player.current.play(0))
  expect(asked).toHaveLength(1)
})

it('each player names its own play, the same in all it asks, with the quality it is at (#3359)', async () => {
  const [one, other] = [open(), open()]
  await act(() => one.current.play(0))
  await act(() => other.current.play(0))
  const [first, rest, second] = asked
  expect(first!.play).toMatch(/^[\w-]{8,64}$/)
  expect(rest!.play).toBe(first!.play)
  expect(second!.play).not.toBe(first!.play)
  expect(first!.pickedQuality).toBe(false)
})

const atLimit = (maxResolution: 0 | 2160): FilmPlayerProps => ({
  ...film,
  profile: { ...film.profile, maxResolution },
})

it('"Até 4K" is her choice also when the profile allows no more than that (#3359)', async () => {
  const { result: player } = renderHook(() =>
    usePlayer(atLimit(2160), () => {}),
  )
  await act(() => player.current.play(0))
  expect(asked.at(-1)).toMatchObject({ maxResolution: 2160 })
  expect(asked.at(-1)!.pickedQuality).toBe(false)
  await act(() => player.current.chooseQuality(1080))
  expect(asked.at(-1)).toMatchObject({ maxResolution: 1080 })
  expect(asked.at(-1)!.pickedQuality).toBe(false)
  await act(() => player.current.chooseQuality(2160))
  const picked = asked.at(-1)!
  expect(picked).toMatchObject({ maxResolution: 2160, pickedQuality: true })
  // What it goes on to ask keeps her choice: another file, or one she picks.
  await act(() => player.current.play(1, true))
  expect(asked.at(-1)).toMatchObject({ pickedQuality: true })
  await act(() => player.current.chooseQuality(0))
  expect(asked.at(-1)!.pickedQuality).toBe(false)
})
