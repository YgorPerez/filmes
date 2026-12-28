// A title that the Finder took out of AniList and that she made again there: an undo leaves it as she made it (#4952).
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  markEpisodes,
  personRate,
  serviceSummary,
} from '../../src/index.ts'
import { episodeId, useAnime as animeScene } from '../anime-shows.ts'
import { installed } from '../sources/anilist-logins.ts'
import type { AniEntry } from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import { diesAt, filmThere, manyMapped } from './anilist-many.ts'
import { aniListScene } from './anilist-scene.ts'
import { cutsAt, emptied, untilCut } from './cuts.ts'
import { liveOf, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const SCORES = [0, 87, 40]
const STATES = [
  ['PLANNING', [0]],
  ['CURRENT', [0, 1, 12]],
  ['PAUSED', [0, 1, 12]],
  ['DROPPED', [0, 1, 12]],
  ['COMPLETED', [12]],
] as const
const allOf = (episodes: number) =>
  STATES.flatMap(([status, all]) =>
    [...new Set(all.map((n) => Math.min(n, episodes)))].flatMap((progress) =>
      SCORES.map((score) => ({ status, progress, score })),
    ),
  )

const sceneOf = async (count: number, episodes?: number) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  const anime = animeScene()
  const films = manyMapped(anime, count, episodes)
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const live = liveOf(simkl)
  const scene = await aniListScene(anime, {
    others: [
      {
        ...live,
        // The states go last, as `simkl-posts.ts` sends them.
        write: (who, changes, lease) =>
          live.write(
            who,
            changes.toSorted(
              (a, b) =>
                Number(a.change === 'state') - Number(b.change === 'state'),
            ),
            lease,
          ),
      },
    ],
  })
  const { site, sync, run } = scene
  site.scoreFormat = 'POINT_100'
  site.knows(
    ...films.map((one) => ({
      ...filmThere(one),
      ...(episodes && { episodes, format: 'TV' }),
    })),
  )
  const passes = () => {
    vi.setSystemTime(Date.now() + 3_600_000)
    site.runUntil(Date.now())
  }
  return {
    ...scene,
    films,
    passes,
    /** All of them as `was`, and out of Simkl: the Finder takes them out of
     * AniList too, once she says that she meant it. */
    takesOut: async (was: Partial<AniEntry>) => {
      for (const { there } of films) site.put(there, was)
      await sync(2)
      await emptied(simkl, sync, async () => {
        const { stopped } = await run(
          serviceSummary({ person, service: 'simkl' }),
        )
        if (stopped)
          await run(
            answerServiceStop({
              person,
              service: 'simkl',
              stop: stopped.id,
              answer: 'confirm',
            }),
          )
      })
      passes()
      // One she watches or has seen may stay with nothing in it.
      const left = films.flatMap(({ there }) => site.of(there) ?? [])
      expect(left).toEqual(
        episodes === 12 && (was.progress ?? 0) > 0
          ? left.map(() => expect.objectContaining({ progress: 0, score: 0 }))
          : [],
      )
    },
  }
}

const FINISHED = { status: 'COMPLETED', progress: 1, score: 87 } as const
const WANTED = { status: 'PLANNING', score: 87 } as const

test.each([
  ['film', 1, FINISHED, false],
  ['film', 1, FINISHED, true],
  ['show', 12, WANTED, false],
  ['show', 12, WANTED, true],
] as const)(
  'an undo leaves every %s of %i that she made again as %o (synced: %s)',
  async (kind, episodes, was, synced) => {
    const again = allOf(episodes)
    const { site, films, passes, takesOut, sync, undo } = await sceneOf(
      again.length,
      kind === 'show' ? episodes : undefined,
    )
    await takesOut(was)
    for (const [n, is] of again.entries()) site.put(films[n]!.there, is)
    const now = () => films.map(({ there }) => ({ ...site.of(there)! }))
    const hers = now()
    if (synced) await sync()
    expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
    expect(now()).toEqual(hers)
    passes()
    await sync(3)
    expect(now()).toEqual(hers)
  },
)

test.each(['rates', 'marks an episode'])(
  'once she made it again and %s here, the undo takes back only that',
  async (what) => {
    const { site, films, passes, takesOut, sync, undo, run } = await sceneOf(
      1,
      12,
    )
    const { id, there } = films[0]!
    await takesOut(WANTED)
    site.put(there, { status: 'PLANNING' })
    await sync(2)
    passes()
    const rates = what === 'rates'
    if (rates)
      await run(personRate({ person, ratings: [{ film: id, rating: 5 }] }))
    else
      await run(
        markEpisodes({
          person,
          show: id,
          episodes: [episodeId(id, 1, 1)],
          date: '2026-11-19',
        }),
      )
    await sync(2)
    expect(site.of(there)).toMatchObject(
      rates ? { score: 50 } : { progress: 1 },
    )
    passes()
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(there)).toMatchObject({
      status: 'PLANNING',
      progress: 0,
      score: 0,
    })
  },
)

test.each([
  { ...WANTED, progress: 0 },
  { status: 'CURRENT', score: 87, progress: 5 },
  { status: 'PAUSED', score: 87, progress: 5 },
  { status: 'DROPPED', score: 87, progress: 5 },
  { status: 'COMPLETED', score: 0, progress: 12 },
] as const)('an undo of %o ends the same wherever it is cut', async (was) => {
  for (const how of ['down', 'lost', 'taken', 'dies'] as const) {
    let wasCut = true
    let at = 1
    for (; wasCut; at++) {
      const scene = await sceneOf(1, 12)
      const { site, films, passes, takesOut, sync, undo, logins } = scene
      const { there } = films[0]!
      await takesOut(was)
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, installed, at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      for (let i = 0; i < 4; i++) {
        for (let hours = 0; hours < 7; hours++) passes()
        await sync()
      }
      expect([how, at, site.of(there)]).toMatchObject([how, at, was])
      vi.useRealTimers()
    }
    // The last round had nothing left to cut.
    expect([how, at > 4]).toEqual([how, true])
  }
})

test('one she makes again while an undo is cut is hers', async () => {
  for (const how of ['lost', 'dies'] as const) {
    let wasCut = true
    let at = 1
    let begun = 0
    for (; wasCut; at++) {
      const scene = await sceneOf(1, 12)
      const { site, films, passes, takesOut, sync, undo, logins } = scene
      const { there } = films[0]!
      await takesOut(WANTED)
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, installed, at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      // The undo had put it there, and did not get to know.
      if (site.of(there)) {
        begun++
        site.remove(there)
      }
      site.put(there, { status: 'PAUSED', progress: 1 })
      const hers = { ...site.of(there)! }
      for (let i = 0; i < 4; i++) {
        for (let hours = 0; hours < 7; hours++) passes()
        await sync()
      }
      expect([how, at, site.of(there)]).toEqual([how, at, hers])
      vi.useRealTimers()
    }
    expect([how, begun > 1]).toEqual([how, true])
  }
})

test.each([87, 0])(
  'a planned one that an undo put back with score %i stays planned as she gives it another there',
  async (score) => {
    const { site, films, passes, takesOut, sync, undo } = await sceneOf(1, 12)
    const { there } = films[0]!
    await takesOut({ status: 'PLANNING', score })
    await undo()
    await sync(2)
    passes()
    site.put(there, { score: 40 })
    for (let i = 0; i < 4; i++) {
      await sync()
      expect(site.of(there)).toMatchObject({
        status: 'PLANNING',
        progress: 0,
        score: 40,
      })
    }
  },
)
