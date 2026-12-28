import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { NARUTO, TITAN, useAnime } from '../anime-shows.ts'
import {
  FILM,
  FIRST,
  malScene,
  naruto,
  row,
  SHOW,
  SPIRITED,
  THIRD,
  titan,
} from './mal-scene.ts'

const DAY = 86_400_000
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

/** An entry that says nothing of the titles of a test. */
const OTHER = row(1772, 'plan_to_watch')
const eps = (last: number, first = 1) =>
  Array.from({ length: last - first + 1 }, (_, n) => naruto(first + n))

test('nothing goes before she brings a file, and then what the file lacks goes', async () => {
  const s = await malScene(useAnime())
  await s.mark(NARUTO, eps(3))
  await s.rate(NARUTO, 8)
  await s.sync()
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends).toMatchObject({
    needsFile: true,
    last: null,
  })
  await s.file(OTHER)
  expect(s.woken).toContain('session teo')
  await s.sync()
  expect(s.sent()).toEqual([
    '20 status=watching&num_watched_episodes=3&score=8',
  ])
  expect((await s.summary()).sends).toEqual({
    needsFile: false,
    last: Date.now(),
    left: 0,
    asks: [],
  })
  await s.sync()
  expect(s.sent()).toEqual([])
})

test('the progress goes up from her own, one entry per part, and is completed where the part ends', async () => {
  const s = await malScene(useAnime())
  s.site.put(FIRST, 'watching', 24, 9).put(THIRD[1], 'plan_to_watch', 0)
  await s.file(row(FIRST, 'watching', 24, 9), row(THIRD[1], 'plan_to_watch'))
  await s.mark(TITAN, [titan(1, 25), titan(3, 13), titan(3, 14), titan(3, 16)])
  await s.rate(TITAN, 7)
  await s.sync()
  expect(s.there(FIRST)).toBe('completed 25 9')
  // Episode 4 of the part does not count the third one as seen, and the
  // Nota of the whole show is of no part.
  expect(s.there(THIRD[1])).toBe('watching 2 0')
  expect(s.there(THIRD[0])).toBeUndefined()
})

test('a Nota or a state of hers there that was another one here stays', async () => {
  const s = await malScene(useAnime())
  await s.rate(SPIRITED, 6)
  await s.state(NARUTO, 'left')
  await s.file(row(FILM, 'completed', 1, 9), row(SHOW, 'on_hold', 5, 7))
  await s.sync()
  expect(s.sent()).toEqual([])
  vi.setSystemTime(Date.now() + DAY)
  await s.rate(SPIRITED, 10)
  await s.mark(NARUTO, eps(6, 6))
  await s.sync()
  expect(s.sent().toSorted()).toEqual([
    '199 score=10',
    '20 status=watching&num_watched_episodes=6',
  ])
})

test('only what the Finder put there goes down, and never under her file', async () => {
  const s = await malScene(useAnime())
  s.site.put(SHOW, 'watching', 5)
  await s.file(row(SHOW, 'watching', 5))
  await s.sync()
  await s.unmark(...eps(5, 4))
  await s.sync()
  expect(s.sent()).toEqual([])
  await s.mark(NARUTO, eps(8, 4))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 8 0')
  await s.unmark(...eps(8, 4))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 5 0')
})

test('an entry leaves only when the Finder created it and nothing is left here', async () => {
  const s = await malScene(useAnime())
  s.site.put(FILM, 'plan_to_watch', 0).put(THIRD[1], 'watching', 0)
  await s.file(row(FILM, 'plan_to_watch'), row(THIRD[1], 'watching'))
  await s.mark(NARUTO, eps(2))
  await s.mark(TITAN, [titan(3, 13)])
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 2 0')
  await s.unmark(...eps(2), titan(3, 13))
  await s.sync()
  expect(s.there(SHOW)).toBeUndefined()
  expect(s.there(THIRD[1])).toBe('watching 0 0')
  expect(s.there(FILM)).toBe('plan_to_watch 0 0')
})

test('a rewatch keeps its progress and state, and takes the Nota', async () => {
  const s = await malScene(useAnime())
  await s.file(row(SHOW, 'watching', 4, 0, '<my_rewatching>1</my_rewatching>'))
  await s.mark(NARUTO, eps(9, 5))
  await s.rate(NARUTO, 9)
  await s.sync()
  expect(s.sent()).toEqual(['20 score=9'])
})

test('a film goes as watched, and a listed one as planned', async () => {
  const s = await malScene(useAnime())
  await s.file(OTHER)
  await s.list(SPIRITED)
  await s.sync()
  expect(s.there(FILM)).toBe('plan_to_watch 0 0')
  await s.see(SPIRITED)
  await s.sync()
  expect(s.there(FILM)).toBe('completed 1 0')
})

test('a paused or left show goes, and comes back as she goes on', async () => {
  const s = await malScene(useAnime())
  await s.file(row(SHOW, 'watching', 3))
  await s.state(NARUTO, 'paused')
  await s.sync()
  expect(s.sent()).toEqual(['20 status=on_hold'])
  await s.state(NARUTO, null)
  await s.sync()
  expect(s.sent()).toEqual(['20 status=watching'])
})

test('a day after the file, a title it lacks waits for her word', async () => {
  const s = await malScene(useAnime())
  await s.file(OTHER)
  await s.sync()
  vi.setSystemTime(Date.now() + DAY)
  await s.mark(NARUTO, eps(2))
  await s.see(SPIRITED)
  await s.sync()
  expect(s.sent()).toEqual([])
  const { sends } = await s.summary()
  expect(sends!.asks.map(({ id }) => id).toSorted((a, b) => a - b)).toEqual([
    SHOW,
    FILM,
  ])
  expect(await s.answer(true, [SHOW])).toEqual({ answered: 1 })
  expect(await s.answer(false)).toEqual({ answered: 1 })
  await s.sync()
  expect(s.sent()).toEqual([
    '20 status=watching&num_watched_episodes=2&score=0',
  ])
  await s.sync()
  expect((await s.summary()).sends!.asks).toEqual([])
  // A file that has it says all there is to know.
  s.site.put(FILM, 'completed', 1, 7)
  await s.file(OTHER, row(FILM, 'completed', 1, 7), row(SHOW, 'watching', 2))
  await s.sync()
  expect(s.there(FILM)).toBe('completed 1 7')
})

test('one that left her list since the last file does not come back by itself', async () => {
  const s = await malScene(useAnime())
  await s.file(row(SHOW, 'watching', 5))
  await s.sync()
  await s.file(OTHER)
  await s.mark(NARUTO, eps(6, 6))
  await s.sync()
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends!.asks).toMatchObject([{ id: SHOW }])
})

test('an adult title goes nowhere, as in the file', async () => {
  const s = await malScene(useAnime())
  await s.file(OTHER)
  await s.see(SPIRITED)
  s.sql(
    `INSERT INTO adultos VALUES ('adult', '${SPIRITED}', 'IMDb', '2026-01-01')`,
  )
  await s.sync()
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends!.asks).toEqual([])
})

test('taking the file out stops the sends and takes nothing out there', async () => {
  const s = await malScene(useAnime())
  await s.file(row(SHOW, 'watching', 5, 8))
  await s.mark(NARUTO, eps(6, 6))
  await s.sync()
  s.sent()
  await s.disconnect()
  expect(s.record()).toBeNull()
  s.login.connect('teo')
  await s.sync()
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends).toMatchObject({ needsFile: true })
})
