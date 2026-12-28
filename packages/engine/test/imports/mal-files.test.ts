import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  forgetService,
  importAnimeFile,
  personRatingOf,
  previewImport,
} from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  FILM,
  malScene,
  type MalScene,
  naruto,
  person,
  row,
  SHOW,
  SPIRITED,
} from './mal-scene.ts'
import { liveOf } from './two-services.ts'

// What a file may say of her list, and what it may not (#4199).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const eps = (last: number, first = 1) =>
  Array.from({ length: last - first + 1 }, (_, n) => naruto(first + n))

const NOT_HERS = [
  ['her manga list', '<manga><manga_id>1</manga_id></manga>', 'anime_manga'],
  ['an empty list', '', 'anime_empty'],
  ['a list nobody can read', '<anime>', 'anime_xml'],
] as const

/** Neither the preview nor the import takes it. */
const refused = async (s: MalScene, rows: string, reason: string) => {
  const load = importAnimeFile({
    person,
    content: Buffer.from(`<myanimelist>${rows}</myanimelist>`),
  })
  for (const effect of [previewImport(load), load])
    expect(await s.engine.run(effect)).toMatchObject({
      output: { error: { code: 'invalid_file', reason } },
    })
}

test.each(NOT_HERS)(
  '%s is not her anime list: as the first file, nothing goes',
  async (_name, rows, reason) => {
    const s = await malScene(useAnime())
    s.site.put(SHOW, 'completed', 220, 10)
    await s.mark(NARUTO, eps(3))
    s.woken.length = 0
    await refused(s, rows, reason)
    expect(s.woken).toEqual([])
    expect(s.record()).toBeNull()
    await s.sync()
    expect(s.sent()).toEqual([])
    expect((await s.summary()).sends).toMatchObject({
      needsFile: true,
      asks: [],
    })
  },
)

test.each(NOT_HERS)(
  '%s after a good file changes nothing of what went, waits or asks',
  async (_name, rows, reason) => {
    const s = await malScene(useAnime())
    s.site.put(SHOW, 'watching', 5, 7)
    await s.file(row(SHOW, 'watching', 5, 7))
    await s.mark(NARUTO, eps(6, 6))
    await s.sync()
    await s.mark(NARUTO, eps(7, 7))
    s.site.troubles.push('lost', 'offline', 'offline')
    await s.sync()
    await s.see(SPIRITED)
    const before = s.record()
    s.woken.length = 0
    await refused(s, rows, reason)
    expect(s.record()).toEqual(before)
    expect(s.woken).toEqual([])
    await s.undo()
    await s.sync()
    expect(s.there(SHOW)).toBe('watching 5 7')
    expect(s.there(FILM)).toBeUndefined()
  },
)

test('a file with both kinds says what is in its anime entries', async () => {
  const s = await malScene(useAnime())
  s.site.put(SHOW, 'watching', 5, 7)
  await s.file(
    '<manga><manga_id>20</manga_id></manga>',
    row(SHOW, 'watching', 5, 7),
  )
  await s.mark(NARUTO, eps(6, 6))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 6 7')
})

test('a Nota the Finder calculates never goes, and does not come back as one of hers', async () => {
  const s = await malScene(useAnime())
  s.site.put(SHOW, 'watching', 3)
  await s.file(row(SHOW, 'watching', 3))
  await s.rateEpisodes(NARUTO, eps(3), 8)
  await s.sync()
  expect(s.sent()).toEqual([])
  await s.file(row(SHOW, 'watching', 3, s.site.list.get(SHOW)!.score))
  expect(s.given(NARUTO)).toEqual([])
  await s.rateEpisodes(NARUTO, eps(8, 4), 2)
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 8 0')
  // The Finder still calculates it from what she rates.
  expect(await s.run(personRatingOf({ person, film: NARUTO }))).toMatchObject({
    rating: 2,
  })
  await s.unmark(...eps(8))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 3 0')
  expect(s.given(NARUTO)).toEqual([])
})

test('her own Nota taken out leaves none there, with one calculated here', async () => {
  const s = await malScene(useAnime())
  s.site.put(SHOW, 'watching', 3)
  await s.file(row(SHOW, 'watching', 3))
  await s.rateEpisodes(NARUTO, eps(3), 8)
  await s.rate(NARUTO, 9)
  await s.sync()
  expect(s.sent()).toEqual(['20 score=9'])
  await s.unrate(NARUTO)
  await s.sync()
  expect(s.sent()).toEqual(['20 score=0'])
  await s.sync()
  expect(s.sent()).toEqual([])
})

const LEAVES = [
  ['taken out', null, 'watching 3 0', undefined],
  // An episode seen anywhere is seen, and a new file takes no title out.
  [
    'followed by one with less',
    [row(SHOW, 'watching', 3), row(FILM, 'completed', 1)],
    'watching 5 0',
    'completed 1 0',
  ],
] as const

test.each(LEAVES)(
  'what only a Kitsu file had leaves there with it: %s',
  async (_name, rows, show, film) => {
    const s = await malScene(useAnime())
    s.site.put(SHOW, 'watching', 3)
    await s.file(row(SHOW, 'watching', 3), row(1772, 'plan_to_watch'))
    await s.kitsuFile(row(SHOW, 'watching', 5, 8), row(FILM, 'completed', 1, 6))
    await s.create()
    expect(s.there(SHOW)).toBe('watching 5 8')
    expect(s.there(FILM)).toBe('completed 1 6')
    if (rows) await s.kitsuFile(...rows)
    else await s.dropFileOf('kitsu')
    await s.sync()
    expect(s.there(SHOW)).toBe(show)
    expect(s.there(FILM)).toBe(film)
    s.sent()
    await s.sync()
    expect(s.sent()).toEqual([])
  },
)

test('a film a Kitsu file only planned leaves with it', async () => {
  const s = await malScene(useAnime())
  await s.file(row(1772, 'plan_to_watch'))
  await s.kitsuFile(row(FILM, 'plan_to_watch'))
  await s.create()
  expect(s.there(FILM)).toBe('plan_to_watch 0 0')
  await s.dropFileOf('kitsu')
  await s.sync()
  expect(s.there(FILM)).toBeUndefined()
})

test('what leaves with a service she disconnects stays there', async () => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
    oneEntry: false,
  }).connect(person)
  const s = await malScene(useAnime(), { others: [liveOf(simkl)] })
  s.site.put(FILM, 'plan_to_watch', 0)
  await s.file(row(FILM, 'plan_to_watch'))
  const title = {
    kind: 'film',
    ids: { mal: String(FILM) },
    anime: true,
  } as const
  const at = '2026-11-19T10:00:00Z'
  simkl.does(person, { change: 'watched', title, at })
  simkl.does(person, { change: 'rated', title, rating: 6, at })
  await s.sync()
  expect(s.there(FILM)).toBe('completed 1 6')
  s.sent()
  simkl.disconnect(person)
  await s.run(forgetService({ person, service: 'simkl' }))
  expect(s.given(SPIRITED)).toEqual([])
  await s.sync()
  expect(s.sent()).toEqual([])
  // The undo of what went stands.
  await s.undo()
  expect(s.there(FILM)).toBe('plan_to_watch 0 0')
})

test('a file that comes in the middle of a send is what the next write goes by', async () => {
  const s = await malScene(useAnime())
  s.site.put(SHOW, 'watching', 3).put(FILM, 'plan_to_watch', 0)
  await s.file(row(SHOW, 'watching', 3), row(FILM, 'plan_to_watch'))
  await s.mark(NARUTO, eps(5, 4))
  await s.see(SPIRITED)
  let ids: number[] = []
  s.site.onRequest = async () => {
    s.site.onRequest = null
    // By then she has gone further on both, and has rated them there.
    vi.setSystemTime(Date.now() + 1000)
    s.site.put(SHOW, 'on_hold', 9, 7).put(FILM, 'completed', 1, 4)
    await s.file(row(SHOW, 'on_hold', 9, 7), row(FILM, 'completed', 1, 4))
    ids = [SHOW, FILM]
  }
  await s.sync()
  expect(ids).toHaveLength(2)
  const [first, ...later] = s.sent()
  // The one on its way when the file came cannot be called back.
  const other = first!.startsWith(`${SHOW} `) ? FILM : SHOW
  expect(later.filter((one) => one.startsWith(`${other} `))).toEqual([])
  expect(s.there(other)).toBe(other === SHOW ? 'on_hold 9 7' : 'completed 1 4')
})
