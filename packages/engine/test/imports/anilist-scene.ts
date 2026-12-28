import { onTestFinished } from 'vite-plus/test'
import {
  AniListGate,
  aniListService,
  episodeHistory,
  makeEngine,
  markEpisodes,
  personRate,
  personRatingsOf,
  personSeenOf,
  serviceSummary,
  showStates,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
  type LiveService,
} from '../../src/index.ts'
import {
  episodeId,
  TITAN,
  TITAN_SEASONS,
  type useAnime,
} from '../anime-shows.ts'
import { AniListLogins, installed } from '../sources/anilist-logins.ts'
import { AniListSite } from '../sources/anilist-site.ts'
import { ok, person } from './two-services.ts'

// Teo's AniList (#4198): Attack on Titan, whose third season is two entries there, and Spirited Away.

export const SPIRITED = 'tt0245429'
export const SPIRITED_THERE = 199
/** Attack on Titan there, by season and part. */
export const FIRST = 16498
export const SECOND = 20958
export const THIRD = [99147, 104578] as const
/** An adult title, which nothing here may ever say. */
export const ADULT = 666

export const titan = (season: number, number: number) =>
  episodeId(TITAN, season, number)

export const aniListScene = async (
  scene: ReturnType<typeof useAnime>,
  {
    gate = new AniListGate(0),
    over = (live) => live,
    others = [],
  }: {
    gate?: AniListGate
    over?: (live: LiveService) => LiveService
    others?: readonly LiveService[]
  } = {},
) => {
  scene.add(TITAN, TITAN_SEASONS)
  scene.add(SPIRITED)
  await scene.update()
  const site = installed(new AniListSite())
  site.knows(
    { id: FIRST, idMal: 16498, episodes: 25, title: 'Titan' },
    { id: SECOND, idMal: 25777, episodes: 12, title: 'Titan 2' },
    { id: THIRD[0], idMal: 35760, episodes: 12, title: 'Titan 3' },
    { id: THIRD[1], idMal: 38524, episodes: 10, title: 'Titan 3b' },
    { id: SPIRITED_THERE, idMal: 199, episodes: 1, format: 'MOVIE' },
    { id: ADULT, isAdult: true, title: 'Unspeakable' },
  )
  const logins = new AniListLogins(site, person)
  const live = aniListService(logins.connection, gate)
  const services = [over(live), ...others]
  const engineOn = (day = '2026-11-20') => {
    const engine = makeEngine(
      { ...scene.fixture.vars, ...scene.vars, FILMES_HOJE: day },
      { services },
    )
    onTestFinished(() => engine.dispose())
    return engine
  }
  let engine = engineOn()
  const run = <A, E>(effect: Parameters<typeof engine.run<A, E>>[0]) =>
    ok(engine.run(effect))
  return {
    ...scene,
    site,
    logins,
    live,
    /** It is another day: two Notas of one day have no order in the Finder. */
    today: (day: string) => {
      engine = engineOn(day)
    },
    run,
    sync: async (times = 1) => {
      for (let i = 0; i < times; i++)
        await run(syncServices({ person, asked: true }))
    },
    mark: (episodes: readonly string[], date = '2026-11-19') =>
      run(markEpisodes({ person, show: TITAN, episodes: [...episodes], date })),
    unmark: (episodes: readonly string[]) =>
      run(unmarkEpisodes({ person, episodes: [...episodes] })),
    /** A Nota of hers in the Finder, from 1 to 10. */
    rate: (film: string, rating: number) =>
      run(personRate({ person, ratings: [{ film, rating }] })),
    /** The one it has. */
    nota: async (film: string) =>
      (await run(personRatingsOf({ person, films: [film] })))[film],
    seen: async (film: string) =>
      film in (await run(personSeenOf({ person, films: [film] }))),
    /** The episodes of Titan in her history. */
    history: async () => {
      const all = JSON.stringify(await run(episodeHistory(person)))
      return TITAN_SEASONS.flatMap((size, season) =>
        Array.from({ length: size }, (_, n) => titan(season + 1, n + 1)),
      ).filter((id) => all.includes(id))
    },
    states: async () => JSON.stringify(await run(showStates({ person }))),
    undo: () => run(undoServiceSends({ person, service: 'anilist' })),
    summary: () => run(serviceSummary({ person, service: 'anilist' })),
    /** The mutations since the last time. */
    sent: () => site.sent.splice(0),
  }
}
