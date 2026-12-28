import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { importAnimeFile, previewImport } from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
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
