// No fact leaves a service or the Finder unless somebody took it out (#4232): random sequences, by a fixed seed, of what she
// does in the Finder, on Simkl (`SimklSite`, by its documentation) and on a second service, with writes that are refused or
// whose answer is lost, and undos. A failure prints the steps that led to it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  episodeHistory,
  makeEngine,
  markEpisodes,
  personRate,
  personRatingsOf,
  personSeen,
  personSeenOf,
  serviceSummary,
  setShowState,
  simklService,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
  unseeFilm,
  watchlistAdd,
  watchlistRemove,
  type LiveService,
} from '../../src/index.ts'
import { episodeId, NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  SimklLogins,
  SimklSite,
  type SimklItem,
} from '../sources/simkl-site.ts'
import { FILMS, liveOf, ok, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const HARBOR = 'tt9050701'
const HARBOR_EPISODES = ['tt9050711', 'tt9050712', 'tt9050713'] as const
const NARUTO_EPISODES = [1, 2, 3, 4].map((n) => episodeId(NARUTO, 1, n))
const film = FILMS[0]!
const ANIME_SIMKL = 900

/** The same numbers each time for a seed. */
const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

/** Naruto, whose entry has four episodes as here, or two that are two each. */
const mappedScene = async (
  scene: ReturnType<typeof useAnime>,
  ranged: boolean,
) => {
  scene.add(NARUTO, [4])
  const file = join(scene.recordings, 'anime/mappings.json')
  const map = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    Record<string, Record<string, string>>
  >
  const ranges: Record<string, string> = ranged
    ? { '1-2': '1-4|-2' }
    : { '1-4': '1-4' }
  for (const key of ['anidb:239:R', 'anilist:20', 'mal:20']) {
    const entry = map[key]
    if (!entry) continue
    for (const to of Object.keys(entry)) {
      if (to.includes('show')) delete entry[to]
      else entry[to] = ranged ? { '1-2': '1-2' } : { '1-4': '1-4' }
    }
    entry[`imdb_show:${NARUTO}:s1`] = ranges
  }
  writeFileSync(file, JSON.stringify(map))
  await scene.update()
  const [entry] = await scene.entries(NARUTO)
  const simkl = entry!.sites.find(({ site }) => site === 'simkl')
  return { scene, simkl: Number(simkl?.id ?? ANIME_SIMKL) }
}

const bothServices = async (
  mapped: ReturnType<typeof useAnime>,
  ranged: boolean,
  oneEntry: boolean,
) => {
  const { scene, simkl } = await mappedScene(mapped, ranged)
  const site = new SimklSite().install()
  site.applies = true
  const { connection } = new SimklLogins(site, person)
  const kitsu = new FakeService({
    id: 'kitsu',
    sinceCursor: false,
    oneEntry,
  }).connect(person)
  const fails = { how: null as 'refused' | 'lost' | null }
  const failing = (live: LiveService): LiveService => ({
    ...live,
    write: (...args) =>
      fails.how === null
        ? live.write(...args)
        : fails.how === 'refused'
          ? kitsu.refuses()
          : Effect.andThen(live.write(...args), kitsu.refuses()),
  })
  const engine = makeEngine(
    { ...scene.fixture.vars, ...scene.vars },
    {
      services: [
        failing(
          simklService(
            { ...connection, writeToken: connection.accessToken },
            0,
          ),
        ),
        failing(liveOf(kitsu)),
      ],
    },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(effect))
  const anime: SimklItem = {
    kind: 'anime',
    simkl,
    ids: { mal: '20' },
    title: 'Naruto',
    status: 'watching',
    watchedAt: '2026-10-02T21:00:00Z',
    episodes: [
      [1, 1, '2026-10-01T21:00:00Z'],
      [1, 2, '2026-10-02T21:00:00Z'],
    ],
  }
  return {
    site,
    kitsu,
    fails,
    run,
    anime,
    sync: async (times = 1) => {
      for (let i = 0; i < times; i++)
        await run(syncServices({ person, asked: true }))
    },
    undo: () => run(undoServiceSends({ person, service: 'simkl' })),
    summary: (service: 'simkl' | 'kitsu') =>
      run(serviceSummary({ person, service })),
    /** Her watches and Notas in the Finder. */
    here: async () => {
      const history = JSON.stringify(await run(episodeHistory(person)))
      const films = [film]
      const seen = await run(personSeenOf({ person, films }))
      const notes = await run(
        personRatingsOf({ person, films: [film, HARBOR] }),
      )
      return new Set([
        ...[...HARBOR_EPISODES, ...NARUTO_EPISODES].filter((id) =>
          history.includes(id),
        ),
        ...(film in seen ? ['film'] : []),
        ...Object.keys(notes).map((id) => `nota ${id}`),
      ])
    },
    /** And on Simkl, whose anime has episodes of its own. */
    there: () => {
      const [show, movie, entry] = [
        site.find({ imdb: HARBOR }),
        site.find({ imdb: film }),
        site.find({ simkl }),
      ]
      return new Set([
        ...(show?.episodes ?? []).map(
          ([season, n]) => HARBOR_EPISODES[season === 2 ? 2 : n - 1]!,
        ),
        ...(entry?.episodes ?? []).map(([, n]) => `entry ${n}`),
        ...(movie?.status === 'completed' ? ['film'] : []),
        ...(movie?.rating ? [`nota ${film}`] : []),
        ...(show?.rating ? [`nota ${HARBOR}`] : []),
      ])
    },
    onKitsu: () =>
      new Set(
        kitsu.all(person).flatMap(({ change, title }) => {
          const { imdb } = title.ids
          const id =
            title.kind === 'film'
              ? 'film'
              : imdb === NARUTO
                ? NARUTO_EPISODES[title.number! - 1]!
                : HARBOR_EPISODES[title.season === 2 ? 2 : title.number! - 1]!
          return change === 'watched'
            ? [id]
            : change === 'rated'
              ? [`nota ${imdb}`]
              : []
        }),
      ),
  }
}

type Both = Awaited<ReturnType<typeof bothServices>>

/** What she may do next. */
const stepsOf = (
  { site, kitsu, run, anime }: Both,
  random: () => number,
): Record<string, () => unknown> => {
  const one = <A>(all: readonly A[]) => all[Math.floor(random() * all.length)]!
  const now = () => new Date().toISOString()
  const place = (id: string) => {
    const n = HARBOR_EPISODES.indexOf(id as never)
    return n === 2 ? ([2, 1] as const) : ([1, n + 1] as const)
  }
  const show = { kind: 'show', ids: { imdb: HARBOR } } as const
  const movie = { kind: 'film', ids: { imdb: film } } as const
  const episode = (id: string) => {
    const [season, number] = place(id)
    return { ...show, kind: 'episode', season, number } as const
  }
  const harbor = (): SimklItem =>
    site.find({ imdb: HARBOR }) ?? {
      kind: 'shows',
      simkl: 501,
      ids: { imdb: HARBOR },
      title: 'Quiet Harbor',
      status: 'watching',
      episodes: [],
    }
  const marking = (of: string, episodes: readonly string[]) => () =>
    run(
      markEpisodes({
        person,
        show: of,
        episodes: [one(episodes)],
        date: '2026-11-19',
      }),
    )
  const pausing = (of: string, state: 'paused' | 'left' | null) => () =>
    run(setShowState({ person, show: of, state }))
  const without = (item: SimklItem, season: number, number: number) =>
    (item.episodes ?? []).filter(([s, n]) => s !== season || n !== number)
  return {
    'marks an episode': marking(HARBOR, HARBOR_EPISODES),
    'marks an episode of the anime': marking(NARUTO, NARUTO_EPISODES),
    'unmarks an episode': () =>
      run(unmarkEpisodes({ person, episodes: [one(HARBOR_EPISODES)] })),
    'unmarks the show': () =>
      run(unmarkEpisodes({ person, episodes: [...HARBOR_EPISODES] })),
    'unmarks an episode of the anime': () =>
      run(unmarkEpisodes({ person, episodes: [one(NARUTO_EPISODES)] })),
    'pauses the show': pausing(HARBOR, 'paused'),
    'drops the show': pausing(HARBOR, 'left'),
    'goes on with the show': pausing(HARBOR, null),
    'pauses the anime': pausing(NARUTO, 'paused'),
    'goes on with the anime': pausing(NARUTO, null),
    'lists the show': () => run(watchlistAdd({ person, film: HARBOR })),
    'unlists the show': () => run(watchlistRemove({ person, film: HARBOR })),
    'lists the film': () => run(watchlistAdd({ person, film })),
    'unlists the film': () => run(watchlistRemove({ person, film })),
    'sees the film': () =>
      run(personSeen({ person, film, watched: '2026-10-02' })),
    'unsees the film': () => run(unseeFilm({ person, film, undoMs: 1000 })),
    'rates the film': () =>
      run(personRate({ person, ratings: [{ film, rating: one([2, 3, 4]) }] })),
    'rates the show': () =>
      run(
        personRate({
          person,
          ratings: [{ film: HARBOR, rating: one([2, 3, 4]) }],
        }),
      ),
    'Simkl: watches an episode': () => {
      const [season, number] = place(one(HARBOR_EPISODES))
      const item = harbor()
      site.put({
        ...item,
        status: 'watching',
        watchedAt: now(),
        episodes: [...without(item, season, number), [season, number, now()]],
      })
    },
    'Simkl: takes an episode out': () => {
      const [season, number] = place(one(HARBOR_EPISODES))
      const item = site.find({ imdb: HARBOR })
      if (item) site.put({ ...item, episodes: without(item, season, number) })
    },
    'Simkl: watches the anime': () => {
      const item = site.find({ simkl: anime.simkl }) ?? anime
      const number = one([1, 2])
      site.put({
        ...item,
        status: 'watching',
        watchedAt: now(),
        episodes: [...without(item, 1, number), [1, number, now()]],
      })
    },
    'Simkl: rates the show': () => {
      const item = site.find({ imdb: HARBOR })
      if (item) site.rate(item.simkl, 7)
    },
    'Simkl: takes the Nota of the film out': () => {
      const item = site.find({ imdb: film })
      if (item?.rating) site.rate(item.simkl, null)
    },
    'Simkl: takes the show out': () => {
      const item = site.find({ imdb: HARBOR })
      if (item) site.remove(item.simkl)
    },
    'Kitsu: watches an episode': () =>
      kitsu.does(person, {
        change: 'watched',
        title: episode(one(HARBOR_EPISODES)),
        at: now(),
      }),
    'Kitsu: takes an episode out': () =>
      kitsu.does(person, {
        change: 'unwatched',
        title: episode(one(HARBOR_EPISODES)),
      }),
    'Kitsu: takes the Nota of the film out': () =>
      kitsu.does(person, { change: 'unrated', title: movie }),
    'Kitsu: pauses the show': () =>
      kitsu.does(person, {
        change: 'state',
        title: show,
        state: 'paused',
        at: now(),
      }),
    undo: () => undefined,
    'undo again': () => undefined,
  }
}

/** The Finder's episodes that one of the anime's entry is. */
const heldBy = (fact: string, ranged: boolean) => {
  const n = Number(/^entry (\d)$/.exec(fact)?.[1])
  return !n
    ? []
    : ranged
      ? NARUTO_EPISODES.slice(n * 2 - 2, n * 2)
      : [NARUTO_EPISODES[n - 1]!]
}
const entryOf = (fact: string) => {
  const n = NARUTO_EPISODES.indexOf(fact)
  return n < 0 ? fact : `entry ${n + 1}`
}

test('a pause that ends keeps an anime whose episodes are two each here', async () => {
  const { site, run, sync, here, anime } = await bothServices(
    useAnime(),
    true,
    false,
  )
  site.put(anime)
  await sync(2)
  const pause = (state: 'paused' | null) =>
    run(setShowState({ person, show: NARUTO, state }))
  await pause('paused')
  await sync()
  expect(site.find({ simkl: anime.simkl })?.status).toBe('hold')
  await pause(null)
  await sync(2)
  const { status, episodes } = site.find({ simkl: anime.simkl })!
  expect([status, episodes]).toEqual(['watching', anime.episodes])
  expect(await here()).toEqual(new Set(NARUTO_EPISODES))
})

test('an episode that Simkl answers under a title nobody can place stays here', async () => {
  const { site, run, sync, here, anime } = await bothServices(
    useAnime(),
    false,
    false,
  )
  await sync(2)
  const episodes = [NARUTO_EPISODES[3]!]
  await run(
    markEpisodes({ person, show: NARUTO, episodes, date: '2026-11-19' }),
  )
  await sync(3)
  expect(site.find({ simkl: anime.simkl })?.episodes).toHaveLength(1)
  expect(await here()).toEqual(new Set(episodes))
})

const STEPS = 10

test.each(Array.from({ length: 24 }, (_, seed) => seed))(
  'nothing leaves that nobody took out (seed %i)',
  async (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
    const later = (minutes: number) =>
      vi.setSystemTime(Date.now() + minutes * 60_000)
    const random = randomOf(seed)
    const ranged = seed % 2 === 0
    const both = await bothServices(useAnime(), ranged, seed % 4 < 2)
    const { site, fails, sync, undo, summary, here, there, onKitsu } = both
    if (seed % 3 > 0) site.put(both.anime)
    // Without it, Simkl answers with a title nobody can place.
    if (seed % 6 > 0) site.known.set(both.anime.simkl, both.anime)
    const steps = stepsOf(both, random)
    const names = Object.keys(steps)
    /** What somebody took out, and nobody put back. */
    const out = new Set<string>()
    /** What she put on Simkl herself, which no undo takes. */
    const hers = new Set(there())
    await sync(2)
    const log: string[] = []
    const refusals: string[] = []
    for (let i = 0; i < STEPS; i++) {
      later(10)
      // An edit there is as new as one here, and not ahead of the clock.
      site.runUntil(Date.now() - 5 * 60_000)
      const name = names[Math.floor(random() * names.length)]!
      const undoes = name.startsWith('undo')
      const fail = random() < 0.25 ? (['refused', 'lost'] as const) : null
      const how = fail && fail[Math.floor(random() * 2)]!
      log.push(how ? `${name} (${how})` : name)
      const before = [await here(), there(), onKitsu()] as const
      try {
        await steps[name]!()
      } catch (error) {
        // The Finder refuses some, such as a film seen twice.
        refusals.push(String(error))
      }
      expect(
        refusals.filter((one) => !/"code":"(?!internal)/.test(one)),
      ).toEqual([])
      const after = [await here(), there(), onKitsu()] as const
      for (const [at, had] of before.entries()) {
        const [is, simkl] = [after[at]!, at === 1]
        for (const fact of had)
          if (!is.has(fact)) {
            out.add(fact).add(entryOf(fact))
            for (const one of heldBy(fact, ranged)) out.add(one)
            if (simkl) hers.delete(fact)
          }
        for (const fact of is)
          if (!had.has(fact) || (simkl && name.includes('watches'))) {
            out.delete(fact)
            for (const one of heldBy(fact, ranged)) out.delete(one)
            if (!had.has(fact)) out.delete(entryOf(fact))
            if (simkl && !had.has(fact)) hers.add(fact)
          }
      }
      fails.how = how
      const answer = undoes ? await undo() : await sync()
      fails.how = null
      later(10)
      await sync(3)
      const [finder, simkl] = [await here(), there()]
      const said = `${log.join(' > ')}: ${JSON.stringify(answer)}`
      const lost = (had: ReadonlySet<string>, has: ReadonlySet<string>) =>
        [...had].filter((fact) => !has.has(fact) && !out.has(fact))
      expect({ said, finder: lost(after[0], finder) }).toEqual({
        said,
        finder: [],
      })
      const gone = lost(after[1], simkl).filter(
        (fact) => !undoes || hers.has(fact),
      )
      expect({ said, simkl: gone }).toEqual({ said, simkl: [] })
      const { undo: record, stopped } = await summary('simkl')
      expect({ said, stopped, record: undoes ? record : null }).toEqual({
        said,
        stopped: null,
        record: null,
      })
      // An undo gives back what the Finder took: that is hers there again.
      for (const fact of simkl)
        if (undoes && !after[1].has(fact)) {
          hers.add(fact)
          if (!finder.has(fact)) out.delete(fact)
        }
      for (const fact of hers) if (!simkl.has(fact)) hers.delete(fact)
      // All said, a sync more has nothing to say.
      const sent = [site.sent.length, both.kitsu.written.length]
      await sync()
      expect({
        said,
        sent: [site.sent.length, both.kitsu.written.length],
      }).toEqual({ said, sent })
    }
  },
)
