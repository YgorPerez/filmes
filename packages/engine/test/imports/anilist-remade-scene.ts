// Titles that the Finder took out of AniList, and the undo of that (#4952), for the files of `anilist-remade*.test.ts`.
import { expect, vi } from 'vite-plus/test'
import { answerServiceStop, serviceSummary } from '../../src/index.ts'
import { useAnime as animeScene } from '../anime-shows.ts'
import { installed } from '../sources/anilist-logins.ts'
import type { AniEntry } from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import { diesAt, filmThere, manyMapped } from './anilist-many.ts'
import { aniListScene } from './anilist-scene.ts'
import { cutsAt, emptied, untilCut } from './cuts.ts'
import { liveOf, person } from './two-services.ts'

export const WANTED = { status: 'PLANNING', score: 87 } as const

export const sceneOf = async (count: number, episodes?: number) => {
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

/** Undoes it once for each point where it may be cut, and each way. */
export const endsTheSame = async (was: Partial<AniEntry>) => {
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
}
