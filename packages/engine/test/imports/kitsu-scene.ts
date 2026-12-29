import { onTestFinished } from 'vite-plus/test'
import {
  episodeHistory,
  kitsuService,
  makeEngine,
  markEpisodes,
  personRate,
  personRatingsOf,
  serviceSummary,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
} from '../../src/index.ts'
import { episodeId, NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { KitsuLogins, onNetwork } from '../sources/kitsu-logins.ts'
import { KitsuSite } from '../sources/kitsu-site.ts'
import { mappedScene } from './anime-scene.ts'
import { liveOf, ok, person } from './two-services.ts'

// Teo with Naruto on Kitsu, in memory, and in the Finder (#4200).

export const KITSU_NARUTO = 11
const episodes = [1, 2, 3, 4].map((n) => episodeId(NARUTO, 1, n))

export const useSync = (second = false) => sceneOf(useAnime(), second)

const sceneOf = async (anime: ReturnType<typeof useAnime>, second: boolean) => {
  const { scene } = await mappedScene(anime, false)
  const site = onNetwork(
    new KitsuSite().knows({
      id: KITSU_NARUTO,
      title: 'Naruto',
      episodes: 4,
      ageRating: 'PG',
    }),
  )
  const logins = new KitsuLogins(site, person)
  const simkl = new FakeService({ id: 'simkl' }).connect(person)
  const start = () =>
    makeEngine(
      { ...scene.fixture.vars, ...scene.vars },
      {
        services: [
          ...(second ? [liveOf(simkl)] : []),
          kitsuService(logins.connection, 0),
        ],
      },
    )
  let engine = start()
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(effect))
  return {
    scene,
    site,
    logins,
    simkl,
    run,
    /** The process ends, and another one starts on the same data. */
    restart: async () => {
      const old = engine
      engine = start()
      await old.dispose()
    },
    sync: async (times = 1) => {
      for (let i = 0; i < times; i++)
        await run(syncServices({ person, asked: true }))
    },
    mark: (numbers: number[], date = '2026-10-02') =>
      run(
        markEpisodes({
          person,
          show: NARUTO,
          episodes: numbers.map((n) => episodes[n - 1]!),
          date,
        }),
      ),
    unmark: (numbers: number[]) =>
      run(
        unmarkEpisodes({
          person,
          episodes: numbers.map((n) => episodes[n - 1]!),
        }),
      ),
    here: async () => {
      const history = JSON.stringify(await run(episodeHistory(person)))
      return [1, 2, 3, 4].filter((n) => history.includes(episodes[n - 1]!))
    },
    rating: async (title = NARUTO) =>
      Object.values(await run(personRatingsOf({ person, films: [title] }))),
    rate: (rating: number) =>
      run(personRate({ person, ratings: [{ film: NARUTO, rating }] })),
    summary: () => run(serviceSummary({ person, service: 'kitsu' })),
    undo: () => run(undoServiceSends({ person, service: 'kitsu' })),
  }
}

/** With Kitsu's clock near ours: what she did there before is not newer than
 * what comes next here. */
export const syncScene = async (second = false) => {
  const start = useSync
  const scene = await start(second)
  const site: KitsuSite = scene.site
  site.runUntil(Date.now() - 30_000)
  return scene
}
