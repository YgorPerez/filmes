// A title that the Finder took out of Simkl, and the undo of that (#4952): one she has made again there by then is hers, whole,
// and one the undo has begun to put back is finished, wherever it was cut.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { markEpisodes, personRate } from '../../src/index.ts'
import type { SimklItem } from '../sources/simkl-site.ts'
import { diesAt } from './anilist-many.ts'
import { cutsAt, untilCut } from './cuts.ts'
import { skipsPauses } from './no-pauses.ts'
import {
  DAYS,
  EPISODES,
  simklFilm,
  HARBOR,
  isOf,
  later,
  OLD,
  outOfSimkl,
  show,
} from './service-remade-scene.ts'
import { person } from './two-services.ts'

beforeEach(skipsPauses)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const SHOWS = [
  ['plantowatch', [0]],
  ['watching', [0, 1, 2]],
  ['hold', [0, 1, 2]],
  ['dropped', [0, 1, 2]],
  ['completed', [2]],
] as const
const MOVIES = [
  ['plantowatch', [0]],
  ['dropped', [0]],
  ['completed', [1]],
] as const

test.each([
  ['show', show, SHOWS, false],
  ['show', show, SHOWS, true],
  ['film', simklFilm, MOVIES, false],
  ['film', simklFilm, MOVIES, true],
] as const)(
  'an undo leaves every %s that she made again, whatever it is by now',
  async (_, was, states, synced) => {
    later(0)
    const at = new Date(Date.now() + 3_599_000).toISOString()
    const again = states.flatMap(([status, all]) =>
      all.flatMap((seen) =>
        [undefined, 8, 4].map((rating): Partial<SimklItem> => ({
          status,
          ...(rating && { rating }),
          ...(seen > 0 && { watchedAt: at }),
          ...(was.episodes && {
            episodes: DAYS.slice(0, seen).map(([s, n]) => [s, n, at]),
          }),
        })),
      ),
    )
    const { sync, now, undo, remakes } = await outOfSimkl(
      ...again.map((_, n) => ({
        ...was,
        simkl: 9000 + n,
        ids: { imdb: `tt88${String(n).padStart(5, '0')}` },
      })),
    )
    remakes(...again)
    const hers = now()
    if (synced) await sync()
    expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
    expect(now()).toEqual(hers)
    await sync(3)
    expect(now()).toEqual(hers)
  },
)

test.each(['rates', 'marks an episode'])(
  'once she made it again and %s here, the undo takes back only that',
  async (what) => {
    const { site, sync, there, undo, run, remakes } = await outOfSimkl(show)
    remakes({ status: 'plantowatch' })
    await sync(2)
    later()
    if (what === 'rates')
      await run(personRate({ person, ratings: [{ film: HARBOR, rating: 5 }] }))
    else
      await run(
        markEpisodes({
          person,
          show: HARBOR,
          episodes: [EPISODES[0]!],
          date: '2026-11-19',
        }),
      )
    await sync(2)
    const sent = there()!
    expect([sent.rating ?? 0, sent.episodes!.length]).toEqual(
      what === 'rates' ? [5, 0] : [0, 1],
    )
    later()
    site.runUntil(Date.now())
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    const is = there()!
    expect([is.rating ?? null, is.episodes]).toEqual([null, []])
    expect(is.status).toBe('plantowatch')
  },
)

test('what the Finder puts there again itself is not hers: the undo puts back all of the old one', async () => {
  const { run, sync, there, undo } = await outOfSimkl(show)
  await run(
    markEpisodes({
      person,
      show: HARBOR,
      episodes: [EPISODES[2]!],
      date: '2026-11-19',
    }),
  )
  await sync(3)
  expect(isOf(there())).toEqual({
    status: 'watching',
    rating: null,
    episodes: [[2, 1]],
  })
  later()
  await undo()
  expect(isOf(there())).toEqual(isOf(show))
})

test('one she made again stays hers while the undo of another is cut', async () => {
  for (const how of ['down', 'lost', 'taken', 'dies'] as const) {
    let wasCut = true
    let at = 1
    for (; wasCut; at++) {
      const scene = await outOfSimkl(show, {
        ...show,
        simkl: 9000,
        ids: { imdb: 'tt8800000' },
      })
      const { undo, sync, now, restart, logins, remakes, site } = scene
      remakes({ status: 'watching', episodes: DAYS.slice(0, 1) })
      const hers = isOf(now()[0])
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, (one) => one.install(), at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      if (how === 'dies') await restart()
      for (let i = 0; i < 4; i++) {
        later(7 * 3_600_000)
        site.runUntil(Date.now())
        await sync()
      }
      expect([how, at, ...now().map(isOf)]).toEqual([how, at, hers, isOf(show)])
      vi.useRealTimers()
    }
    // The last round had nothing left to cut.
    expect([how, at > 4]).toEqual([how, true])
  }
})

test('what she does here between two tries of an undo does not end it', async () => {
  const { site, sync, there, undo, run } = await outOfSimkl(show)
  site.refuses.add('/sync/ratings')
  await undo()
  await sync(3)
  expect(isOf(there())).toMatchObject({
    rating: null,
    episodes: [
      [1, 1],
      [1, 2],
    ],
  })
  await run(
    markEpisodes({
      person,
      show: HARBOR,
      episodes: [EPISODES[2]!],
      date: '2026-11-19',
    }),
  )
  await sync(2)
  expect(there()!.episodes).toHaveLength(3)
  site.refuses.clear()
  for (let i = 0; i < 3; i++) {
    later(7 * 3_600_000)
    site.runUntil(Date.now())
    await sync()
  }
  expect(there()!.rating).toBe(8)
})

test.each([
  ['rates it', { rating: 4 }],
  ['goes on with it', { episodes: [...DAYS, [2, 1, OLD]] }],
] as const)(
  'she %s there before a cut undo gave it its list back: she is watching it',
  async (_, edit) => {
    const { site, sync, there, undo } = await outOfSimkl({
      ...show,
      status: 'hold',
    })
    site.refuses.add('/sync/add-to-list')
    await undo()
    expect(isOf(there())).toEqual(isOf(show))
    later()
    site.runUntil(Date.now())
    const at = new Date().toISOString()
    site.put({
      ...there()!,
      ...edit,
      ratedAt: at,
      watchedAt: at,
    } as SimklItem)
    const hers = isOf(there())
    site.refuses.clear()
    for (let i = 0; i < 3; i++) {
      later(7 * 3_600_000)
      site.runUntil(Date.now())
      await sync()
    }
    expect(isOf(there())).toEqual(hers)
  },
)
