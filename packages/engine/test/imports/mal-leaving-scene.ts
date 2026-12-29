// She disconnects Simkl while what it brought is on its way to MyAnimeList, for the files of `mal-leaving*.test.ts` (#4199).
import { appendFileSync } from 'node:fs'
import { expect } from 'vite-plus/test'
import { forgetService } from '../../src/index.ts'
import type { useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { malScene, person, row, SHOW } from './mal-scene.ts'
import { liveOf } from './two-services.ts'

const AT = '2026-11-19T10:00:00Z'
export const FIRST_FILM_ID = 800_000

/** Simkl brings a Nota of a show, and films seen with one: the first `there`
 * are on her list as planned, and she says to create the others. */
export const leaving = async (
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
  const ids = Array.from({ length: films }, (_, n) => FIRST_FILM_ID + n)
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
        id < FIRST_FILM_ID + there ? 'plan_to_watch 0 0' : undefined,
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

/** The requests of the send, in two files for the time that each may take. */
export const requestsOf = (half: 1 | 2) =>
  Array.from({ length: SIZE + 1 }, (_, n) => n + 1).filter(
    (nth) => (nth > SIZE / 2 ? 2 : 1) === half,
  )

export const leavesAt = async (
  anime: ReturnType<typeof useAnime>,
  nth: number,
) => {
  const s = await leaving(anime, SIZE, SIZE)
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
}
