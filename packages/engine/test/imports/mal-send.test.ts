import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { forgetService } from '../../src/index.ts'
import { NARUTO, TITAN, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  FILM,
  FIRST,
  malScene,
  naruto,
  person,
  row,
  SHOW,
  SPIRITED,
  THIRD,
  titan,
} from './mal-scene.ts'
import { liveOf } from './two-services.ts'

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

test('nothing goes before she brings a file, and what the file lacks goes with one yes of hers', async () => {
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
  // Her file may be older than what she did there: it waits for her word.
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends!.asks).toMatchObject([{ id: SHOW }])
  expect(await s.answer(true)).toMatchObject({ answered: 1 })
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
    // The state there is hers, and the one here says another thing.
    '20 num_watched_episodes=6',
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
  await s.create()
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
  await s.create()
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

test('a title the file lacks waits for her word, one by one or all', async () => {
  const s = await malScene(useAnime())
  // An export from before she added it there, brought a moment ago.
  s.site.put(SHOW, 'watching', 100, 9)
  await s.file(OTHER)
  await s.mark(NARUTO, eps(2))
  await s.see(SPIRITED)
  await s.sync()
  expect(s.sent()).toEqual([])
  const { sends } = await s.summary()
  expect(sends!.asks.map(({ id }) => id).toSorted((a, b) => a - b)).toEqual([
    SHOW,
    FILM,
  ])
  expect(await s.undo()).toEqual({ status: 'nothing' })
  expect(s.there(SHOW)).toBe('watching 100 9')
  s.site.list.delete(SHOW)
  expect(await s.answer(true, [SHOW])).toMatchObject({ answered: 1 })
  expect(await s.answer(false)).toMatchObject({ answered: 1 })
  // Another file that still has none of them does not ask again.
  await s.file(OTHER)
  await s.sync()
  expect(s.sent()).toEqual(['20 status=watching&num_watched_episodes=2'])
  await s.sync()
  expect((await s.summary()).sends!.asks).toEqual([])
  // A file that has it says all there is to know.
  s.site.put(FILM, 'completed', 1, 7)
  await s.file(OTHER, row(FILM, 'completed', 1, 7), row(SHOW, 'watching', 2))
  await s.sync()
  expect(s.there(FILM)).toBe('completed 1 7')
})

test('her word stands for a day: later she may have added it there', async () => {
  const s = await malScene(useAnime())
  await s.file(OTHER)
  await s.see(SPIRITED)
  await s.sync()
  await s.answer(true)
  vi.setSystemTime(Date.now() + DAY)
  await s.sync()
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends!.asks).toMatchObject([{ id: FILM }])
})

test('without her own Nota, the one the Finder shows goes, and none only when it shows none', async () => {
  const s = await malScene(useAnime())
  s.site.put(SHOW, 'watching', 5, 7)
  await s.file(row(SHOW, 'watching', 5, 7), row(FILM, 'completed', 1))
  await s.rate(NARUTO, 9)
  await s.rate(SPIRITED, 4)
  await s.sync()
  expect(s.sent().toSorted()).toEqual(['199 score=4', '20 score=9'])
  await s.unrate(NARUTO)
  await s.unrate(SPIRITED)
  await s.sync()
  // The Finder shows the one of her file again.
  expect(s.sent().toSorted()).toEqual(['199 score=0', '20 score=7'])
  await s.sync()
  expect(s.sent()).toEqual([])
})

test('what came by a file of her Kitsu goes as the Finder shows it', async () => {
  const s = await malScene(useAnime())
  await s.file(row(SHOW, 'watching', 3))
  await s.kitsuFile(
    row(SHOW, 'on_hold', 5, 8),
    row(FILM, 'completed', 1, 6),
    row(FIRST, 'plan_to_watch'),
  )
  await s.sync()
  expect(s.sent()).toEqual(['20 status=on_hold&num_watched_episodes=5&score=8'])
  expect((await s.summary()).sends!.asks).toMatchObject([{ id: FILM }])
  await s.create()
  expect(s.sent()).toEqual([
    '199 status=completed&num_watched_episodes=1&score=6',
  ])
})

test('a film she means to watch by her Kitsu goes as planned', async () => {
  const s = await malScene(useAnime())
  await s.file(OTHER)
  await s.kitsuFile(row(FILM, 'plan_to_watch'))
  await s.create()
  expect(s.there(FILM)).toBe('plan_to_watch 0 0')
})

test.each([
  ['up', 6, 'dropped 6 0'],
  ['down again', 5, 'dropped 5 0'],
] as const)(
  'paused here and left there, the count goes %s with no state',
  async (_name, last, then) => {
    const s = await malScene(useAnime())
    s.site.put(SHOW, 'dropped', 5)
    await s.state(NARUTO, 'paused')
    await s.file(row(SHOW, 'dropped', 5))
    await s.mark(NARUTO, eps(6, 6))
    await s.sync()
    if (last === 5) {
      await s.unmark(naruto(6))
      await s.sync()
    }
    expect(s.sent().filter((one) => one.includes('status'))).toEqual([])
    expect(s.there(SHOW)).toBe(then)
  },
)

test('fewer episodes in a new file: the ones she saw here go up again', async () => {
  const s = await malScene(useAnime())
  await s.file(row(SHOW, 'watching', 8, 9))
  s.site.put(SHOW, 'watching', 3, 9)
  await s.file(row(SHOW, 'watching', 3, 9))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 8 9')
  await s.undo()
  expect(s.there(SHOW)).toBe('watching 3 9')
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

test('a state that leaves the Finder with another service stays there', async () => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
    oneEntry: false,
  }).connect(person)
  const s = await malScene(useAnime(), { others: [liveOf(simkl)] })
  s.site.put(SHOW, 'watching', 5)
  await s.file(row(SHOW, 'watching', 5))
  await s.state(NARUTO, 'paused')
  await s.sync()
  // Simkl has the state too, and its own is the one the Finder keeps.
  const path = `show-states/${person}.json`
  const { docs } = s.fixture
  docs.write(
    path,
    docs.read(path).replace('"state":', '"source": "simkl", "state":'),
  )
  expect(docs.read(path)).toContain('simkl')
  await s.sync()
  s.sent()
  simkl.disconnect(person)
  await s.run(forgetService({ person, service: 'simkl' }))
  expect(docs.list('show-states')).toEqual([])
  await s.sync()
  expect(s.sent()).toEqual([])
  expect(s.there(SHOW)).toBe('on_hold 5 0')
})
