import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { NARUTO, useAnime } from '../anime-shows.ts'
import type { Trouble } from '../sources/mal-site.ts'
import { FIRST_FILM_ID, leaving } from './mal-leaving-scene.ts'
import { FILM, malScene, naruto, row, SHOW } from './mal-scene.ts'
import { skipsPauses } from './no-pauses.ts'

// She disconnects a service while what it brought is on its way to MyAnimeList (#4199). She took nothing out: what got there
// stays, what had not left yet does not go, and only the undo takes it back.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  skipsPauses()
})
afterEach(() => void vi.useRealTimers())

const TROUBLES: readonly (readonly [string, () => Trouble])[] = [
  ['no answer, and it got there', () => 'lost'],
  ['no connection', () => 'offline'],
  ['a 503', () => new Response('', { status: 503 })],
  ['a 429', () => new Response('', { status: 429 })],
  ['a 403', () => new Response('', { status: 403 })],
]

test.each(
  TROUBLES.flatMap(([name, trouble]) =>
    [0, 2].map((before) => [name, before, trouble] as const),
  ),
)(
  'she disconnects it after a write that failed: %s, after %s good ones',
  async (_name, before, trouble) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = await leaving(useAnime(), 4, 2)
    await s.sync()
    let seen = 0
    // The two that her file lacks go only by her word.
    await s.answer(true)
    s.site.onRequest = () => {
      if (seen++ === before) s.site.troubles.push(trouble())
    }
    await s.sync()
    s.site.onRequest = null
    s.isWhole()
    await s.leave()
    for (let i = 0; i < 4; i++) {
      vi.setSystemTime(Date.now() + 2 * 3_600_000)
      await s.sync()
      s.isWhole()
    }
    const then = s.list()
    await s.sync()
    expect(s.list()).toEqual(then)
    await s.undoes()
  },
)

test('what she does here after it is gone goes as ever', async () => {
  const s = await leaving(useAnime(), 1, 1)
  s.site.onRequest = async () => {
    s.site.onRequest = null
    await s.leave()
  }
  await s.sync()
  await s.sync()
  await s.see(`tt77${FIRST_FILM_ID}`)
  await s.rate(`tt77${FIRST_FILM_ID}`, 4)
  await s.rate(NARUTO, 3)
  await s.sync()
  expect(s.there(FIRST_FILM_ID)).toBe('completed 1 4')
  expect(s.there(SHOW)).toBe('watching 2 3')
  await s.unrate(NARUTO)
  await s.sync()
  expect(s.there(SHOW)).toBe('watching 2 0')
})

test('a show her own file paused stays so once the Kitsu file that said it first goes', async () => {
  const s = await malScene(useAnime())
  await s.kitsuFile(row(SHOW, 'on_hold', 3), row(FILM, 'plan_to_watch'))
  s.site.put(SHOW, 'on_hold', 3)
  await s.file(row(SHOW, 'on_hold', 3))
  await s.sync()
  await s.dropFileOf('kitsu')
  await s.mark(NARUTO, [naruto(4)], '2026-10-30')
  await s.sync()
  expect(s.there(SHOW)).toBe('on_hold 4 0')
})
