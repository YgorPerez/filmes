import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { personImports, removeImport } from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import {
  FILM,
  malScene,
  naruto,
  person,
  row,
  SHOW,
  SPIRITED,
} from './mal-scene.ts'

const DAY = 86_400_000
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const eps = (last: number, first = 1) =>
  Array.from({ length: last - first + 1 }, (_, n) => naruto(first + n))
/** Naruto is hers there, and the film the Finder's. */
const sentScene = async (anime: ReturnType<typeof useAnime>) => {
  const s = await malScene(anime)
  s.site.put(SHOW, 'plan_to_watch', 5, 7)
  await s.file(row(SHOW, 'plan_to_watch', 5, 7))
  await s.mark(NARUTO, eps(8, 6))
  await s.rate(NARUTO, 9)
  await s.see(SPIRITED)
  await s.create()
  expect(s.there(SHOW)).toBe('watching 8 9')
  expect(s.there(FILM)).toBe('completed 1 0')
  s.sent()
  return s
}

test('an undo puts back what the file said and takes out what the Finder created', async () => {
  const s = await sentScene(useAnime())
  expect((await s.summary()).undo).toEqual({
    until: Date.now() + 30 * DAY,
    changes: 2,
    checks: false,
    running: false,
    stayed: 0,
  })
  expect(await s.undo()).toEqual({ status: 'undone', undone: 2, left: 0 })
  expect(s.there(SHOW)).toBe('plan_to_watch 5 7')
  expect(s.there(FILM)).toBeUndefined()
  expect((await s.summary()).undo).toBeNull()
  expect(await s.undo()).toEqual({ status: 'nothing' })
  s.sent()
  await s.sync()
  expect(s.sent()).toEqual([])
})

test('after an undo only what she changes goes', async () => {
  const s = await sentScene(useAnime())
  await s.undo()
  s.sent()
  await s.mark(NARUTO, eps(9, 9))
  await s.sync()
  expect(s.sent()).toEqual(['20 status=watching&num_watched_episodes=9'])
})

test('an undo cut short goes on in the next syncs', async () => {
  const s = await sentScene(useAnime())
  s.site.troubles.push('lost', 'offline', 'offline')
  expect(await s.undo()).toEqual({ status: 'running' })
  expect((await s.summary()).undo).toMatchObject({ running: true })
  await s.sync()
  expect(s.there(SHOW)).toBe('plan_to_watch 5 7')
  expect(s.there(FILM)).toBeUndefined()
  s.sent()
  await s.sync()
  expect(s.sent()).toEqual([])
})

test('what she changed in a new file is hers, and no undo touches it', async () => {
  const s = await sentScene(useAnime())
  s.site.put(SHOW, 'watching', 12, 10).put(FILM, 'completed', 1, 6)
  await s.file(row(SHOW, 'watching', 12, 10), row(FILM, 'completed', 1, 6))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 12 10')
  expect(await s.undo()).toEqual({ status: 'nothing' })
  expect(s.there(FILM)).toBe('completed 1 6')
})

test('a file with what the Finder sent leaves the undo as it was', async () => {
  const s = await sentScene(useAnime())
  await s.file(row(SHOW, 'watching', 8, 9), row(FILM, 'completed', 1))
  await s.sync()
  expect(s.sent()).toEqual([])
  await s.undo()
  expect(s.there(SHOW)).toBe('plan_to_watch 5 7')
  expect(s.there(FILM)).toBeUndefined()
})

test('after 30 days there is no undo, and the sends go on', async () => {
  const s = await sentScene(useAnime())
  vi.setSystemTime(Date.now() + 30 * DAY)
  expect((await s.summary()).undo).toBeNull()
  expect(await s.undo()).toEqual({ status: 'nothing' })
  await s.mark(NARUTO, eps(9, 9))
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 9 9')
  expect((await s.summary()).undo).toBeNull()
})

test('without her file nothing goes, and the undo is still there', async () => {
  const s = await sentScene(useAnime())
  const [record] = (await s.run(personImports(person))).imports
  await s.run(
    removeImport({
      person,
      file: record!.file,
      author: { name: 'Teo', email: '' },
    }),
  )
  await s.sync()
  expect(s.sent()).toEqual([])
  expect((await s.summary()).sends).toMatchObject({ needsFile: true })
  expect(await s.undo()).toMatchObject({ status: 'undone', undone: 2 })
  expect(s.there(SHOW)).toBe('plan_to_watch 5 7')
})

test('what it does not take any more stays as it was, and may be undone later', async () => {
  const s = await sentScene(useAnime())
  s.site.unknown.add(SHOW).add(FILM)
  await s.mark(NARUTO, eps(9, 9))
  await s.sync()
  expect((await s.summary()).undo).toMatchObject({ changes: 2, stayed: 0 })
  expect(await s.undo()).toEqual({ status: 'undone', undone: 0, left: 2 })
  expect((await s.summary()).undo).toEqual({
    until: Date.now() + 30 * DAY,
    changes: 2,
    checks: false,
    running: false,
    stayed: 2,
  })
  await s.sync()
  expect(s.sent()).toEqual([])
  s.site.unknown.clear()
  expect(await s.undo()).toEqual({ status: 'undone', undone: 2, left: 0 })
  expect(s.there(SHOW)).toBe('plan_to_watch 5 7')
  expect(s.there(FILM)).toBeUndefined()
  expect((await s.summary()).undo).toBeNull()
})

test('an undo asked for as a send ends does not wait for her next visit', async () => {
  const s = await sentScene(useAnime())
  const { startSync, endSync } = s.login.connection
  const lease = (await startSync!(person, 60_000))!
  s.woken.length = 0
  expect(await s.undo()).toEqual({ status: 'running' })
  expect(s.woken).toEqual([`session ${person}`])
  await endSync!(person, lease)
  await s.sync()
  expect(s.there(SHOW)).toBe('plan_to_watch 5 7')
  expect(s.there(FILM)).toBeUndefined()
})
