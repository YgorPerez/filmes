import { appendFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { forgetService } from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import type { Trouble } from '../sources/mal-site.ts'
import { FILM, malScene, naruto, person, row, SHOW } from './mal-scene.ts'
import { liveOf } from './two-services.ts'

// She disconnects a service while what it brought is on its way to MyAnimeList (#4199). She took nothing out: what got there
// stays, what had not left yet does not go, and only the undo takes it back.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const AT = '2026-11-19T10:00:00Z'
const FIRST = 800_000

/** Simkl brings a Nota of a show, and films seen with one: the first `there`
 * are on her list as planned, and she says to create the others. */
const leaving = async (
  anime: ReturnType<typeof useAnime>,
  films: number,
  there: number,
) => {
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
    oneEntry: false,
  }).connect(person)
  const s = await malScene(anime, { others: [liveOf(simkl)] })
  const ids = Array.from({ length: films }, (_, n) => FIRST + n)
  for (const id of ids) anime.add(`tt77${id}`)
  appendFileSync(
    `${anime.config}/anime_ids.toml`,
    ids
      .map(
        (id) =>
          `\n[[entries]]\nsite = "mal"\nid = ${id}\ntitle = "tt77${id}"\n`,
      )
      .join(''),
  )
  await s.update()
  s.site.put(SHOW, 'watching', 2)
  const planned = ids.slice(0, there)
  for (const id of planned) s.site.put(id, 'plan_to_watch', 0)
  await s.file(
    row(SHOW, 'watching', 2),
    ...planned.map((id) => row(id, 'plan_to_watch')),
  )
  await s.sync()
  s.sent()
  const title = (id: number, kind: 'film' | 'show') =>
    ({ kind, ids: { mal: String(id) }, anime: true }) as const
  simkl.does(
    person,
    { change: 'rated', title: title(SHOW, 'show'), rating: 9, at: AT },
    ...ids.flatMap((id) => [
      { change: 'watched', title: title(id, 'film'), at: AT } as const,
      {
        change: 'rated',
        title: title(id, 'film'),
        rating: 6,
        at: AT,
      } as const,
    ]),
  )
  const leave = async () => {
    simkl.disconnect(person)
    await s.run(forgetService({ person, service: 'simkl' }))
  }
  const list = () => new Map([...s.site.list].map(([id]) => [id, s.there(id)]))
  const landed = new Set<number>()
  /** It is there as Simkl had it, or as it was before; and what got there does
   * not leave. */
  const isWhole = () => {
    for (const [id, is] of list())
      if (id === SHOW ? is === 'watching 2 9' : is === 'completed 1 6')
        landed.add(id)
      else expect(landed).not.toContain(id)
    expect(s.there(SHOW)).toMatch(/^watching 2 [09]$/)
    for (const id of ids)
      expect([
        'completed 1 6',
        id < FIRST + there ? 'plan_to_watch 0 0' : undefined,
      ]).toContain(s.there(id))
  }
  const undoes = async () => {
    await s.undo()
    await s.sync()
    expect(list()).toEqual(
      new Map([
        [SHOW, 'watching 2 0'],
        ...planned.map((id) => [id, 'plan_to_watch 0 0'] as const),
      ]),
    )
  }
  return { ...s, leave, list, isWhole, undoes }
}

const SIZE = 22

test.each(Array.from({ length: SIZE + 1 }, (_, n) => n + 1))(
  'she disconnects it at request %s of a send',
  async (nth) => {
    const s = await leaving(useAnime(), SIZE, SIZE)
    let requests = 0
    s.site.onRequest = async () => {
      if (++requests === nth) await s.leave()
    }
    await s.sync()
    // The one on its way gets there, and none of the next ones leaves.
    expect(requests).toBe(nth)
    const then = s.list()
    s.isWhole()
    for (let i = 0; i < 3; i++) await s.sync()
    expect(s.list()).toEqual(then)
    await s.undoes()
  },
)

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
  await s.see(`tt77${FIRST}`)
  await s.rate(`tt77${FIRST}`, 4)
  await s.rate(NARUTO, 3)
  await s.sync()
  expect(s.there(FIRST)).toBe('completed 1 4')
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
