import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type LiveService,
  makeEngine,
  markEpisodes,
  personRate,
  personWatchlistOf,
  serviceSummary,
  setShowState,
  showStates,
  syncServices,
  undoServiceSends,
  watchlistAdd,
} from '../../src/index.ts'
import { episodeId, useAnime as animeOf } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { diesAt, manyMapped } from './anilist-many.ts'
import { type cutsAt, untilCut } from './cuts.ts'
import { liveOf, ok, person } from './two-services.ts'

// She undoes a service, rates or watches the shows after that, and undoes it again (#5099). What the first undo left only in
// the Finder, a list or a pause, is not taken for hers there as the show leaves that service whole. A file for each service.

const SERVICES = ['simkl', 'kitsu', 'anilist'] as const
type From = (typeof SERVICES)[number]
type Cut = Parameters<typeof cutsAt>[3]
const STATES = ['planned', 'paused', 'left'] as const
type State = (typeof STATES)[number]
export interface Show {
  readonly id: string
  /** Its number on the anime sites. */
  readonly there: number
}

/** Her account on the double of the service. */
interface Account {
  readonly live: LiveService
  readonly logins: Parameters<typeof diesAt>[0]
  readonly cuts: (at: number, how: Cut) => () => boolean
  /** The clock of the service goes on with ours. */
  readonly passes?: () => void
  /** She writes on one, which an undo then leaves there. */
  readonly writesOn?: (show: Show) => void
  /** Whether it has the show. */
  readonly has: (show: Show) => boolean
}
export type AccountOf = (shows: readonly Show[]) => Account

/** One show in each of the states, on the service and on the `others`. */
const sceneOf = async (
  from: From,
  accountOf: AccountOf,
  others: readonly From[],
) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  const anime = animeOf()
  // Simkl takes a show by its IMDb number, out of the anime map.
  const plain = STATES.map((_, n) => ({ id: `tt880000${n}`, there: n }))
  if (from === 'simkl') for (const { id } of plain) anime.add(id, [4])
  const all = from === 'simkl' ? plain : manyMapped(anime, STATES.length, 4)
  if (from !== 'simkl') await anime.update()
  const shows = STATES.map((state, n) => ({ ...all[n]!, state }))
  const { live, has, logins, cuts, passes, writesOn } = accountOf(shows)
  const later = (ms = 600_000) => {
    vi.setSystemTime(Date.now() + ms)
    passes?.()
  }
  const fakes = others.map((id) =>
    new FakeService({ id, sinceCursor: false }).connect(person),
  )
  const start = () =>
    makeEngine(
      { ...anime.fixture.vars, ...anime.vars },
      { services: [live, ...fakes.map(liveOf)] },
    )
  let engine = start()
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(effect))
  const put = (film: string, state: State) =>
    state === 'planned'
      ? run(watchlistAdd({ person, film }))
      : run(setShowState({ person, show: film, state }))
  for (const { id, state } of shows) await put(id, state)
  return {
    shows,
    fakes,
    run,
    writesOn,
    /** From now on something goes wrong at the `at`th time. The answer ends
     * that, and says whether it came to it. */
    cut: (at: number, how: Cut | 'dies') => {
      const lives = how === 'dies' ? diesAt(logins, at) : cuts(at, how)
      return async () => {
        const wasCut = lives()
        if (how === 'dies') {
          const old = engine
          engine = start()
          await old.dispose()
        }
        return wasCut
      }
    },
    sync: async (times: number, ms?: number) => {
      for (let i = 0; i < times; i++) {
        later(ms)
        await run(syncServices({ person, asked: true }))
      }
    },
    undo: async () => {
      later()
      return await run(undoServiceSends({ person, service: from }))
    },
    /** Whether the service has each one. */
    isThere: () => shows.map(has),
    /** The state of each one in the Finder and on every other service, and
     * whether some service asks about too much that is gone. */
    now: async () => {
      const films = shows.map(({ id }) => id)
      const list = await run(personWatchlistOf({ person, films }))
      const { shows: marks } = await run(showStates({ person }))
      const asks = []
      for (const service of [from, ...others])
        asks.push((await run(serviceSummary({ person, service }))).stopped)
      return {
        finder: films.map((id) =>
          id in list
            ? 'planned'
            : (marks.find((mark) => mark.show === id)?.state ?? null),
        ),
        others: fakes.map((fake) =>
          films.map(
            (id) =>
              fake
                .list(person)
                .flatMap((one) =>
                  one.change === 'state' && one.title.ids.imdb === id
                    ? [one.state]
                    : [],
                )
                .at(0) ?? null,
          ),
        ),
        asks: asks.filter((stop) => stop != null),
      }
    },
  }
}

const SCORES = ['alone', 'hers', "another service's"] as const
const AFTER = ['a score', 'a score and an episode', 'an episode'] as const

export const undoneTwice = (from: From, accountOf: AccountOf) =>
  test.each(
    SCORES.flatMap((score) =>
      AFTER.flatMap((what) =>
        [1, 2, 3].map((syncs) => [what, score, syncs] as const),
      ),
    ),
  )(
    'a second undo after %s (%s, %i syncs) leaves every state where it was',
    async (what, score, syncs) => {
      const s = await sceneOf(
        from,
        accountOf,
        score === 'alone' ? [] : SERVICES.filter((id) => id !== from),
      )
      await s.sync(2)
      expect(s.isThere()).toEqual([true, true, true])
      await s.undo()
      await s.sync(1)
      expect(s.isThere()).toEqual([false, false, false])
      for (const { id } of s.shows) {
        if (what !== 'an episode')
          if (score === "another service's")
            s.fakes[0]!.does(person, {
              change: 'rated',
              title: { kind: 'show', ids: { imdb: id } },
              rating: 6,
              at: new Date().toISOString(),
            })
          else
            await s.run(
              personRate({ person, ratings: [{ film: id, rating: 6 }] }),
            )
        if (what !== 'a score')
          await s.run(
            markEpisodes({
              person,
              show: id,
              episodes: [episodeId(id, 1, 1)],
              date: '2026-11-01',
            }),
          )
      }
      await s.sync(syncs)
      expect(s.isThere()).toEqual([true, true, true])
      expect(await s.undo()).toMatchObject({ status: 'undone', left: 0 })
      expect(s.isThere()).toEqual([false, false, false])
      await s.sync(2)
      expect(s.isThere()).toEqual([false, false, false])
      expect(await s.now()).toEqual({
        finder: STATES,
        others: s.fakes.map(({ id }) =>
          // An episode takes a show out of the watchlist on Simkl.
          id === 'simkl' && what !== 'a score'
            ? [null, 'paused', 'left']
            : STATES,
        ),
        asks: [],
      })
    },
  )

/** The same as the second undo is cut short: what it had taken out by then is
 * known to be its own in the next try. `stays`: she has written on them there,
 * and they are not taken out. */
export const undoneTwiceAndCut = (
  from: From,
  accountOf: AccountOf,
  stays = false,
) =>
  test.each(['down', 'lost', 'taken', 'dies'] as const)(
    `so does one that is cut anywhere (%s, she wrote on them: ${stays})`,
    async (how) => {
      let wasCut = true
      let at = 1
      for (; wasCut; at++) {
        const s = await sceneOf(from, accountOf, [])
        await s.sync(2)
        await s.undo()
        await s.sync(1)
        const ratings = s.shows.map(({ id }) => ({ film: id, rating: 6 }))
        await s.run(personRate({ person, ratings }))
        await s.sync(1)
        expect(s.isThere()).toEqual([true, true, true])
        if (stays) for (const show of s.shows) s.writesOn!(show)
        const ends = s.cut(at, how)
        await untilCut(s.undo(), how)
        wasCut = await ends()
        await s.sync(4, 7 * 3_600_000)
        expect([how, at, s.isThere(), await s.now()]).toEqual([
          how,
          at,
          [stays, stays, stays],
          { finder: STATES, others: [], asks: [] },
        ])
        vi.useRealTimers()
      }
      // The last round had nothing left to cut.
      expect(at).toBeGreaterThan(4)
    },
  )
