// No fact leaves a service or the Finder unless somebody took it out (#4232): random sequences, by a fixed seed, of what she
// does in the Finder, on Simkl (`SimklSite`, by its documentation) and on a second service, with writes that are refused or
// whose answer is lost, with what she does on Simkl while a sync or an undo runs, and undos. A failure prints the steps that led
// to it.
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
import { mappedScene } from './anime-scene.ts'
import { FILMS, liveOf, ok, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const HARBOR = 'tt9050701'
const HARBOR_EPISODES = ['tt9050711', 'tt9050712', 'tt9050713'] as const
const NARUTO_EPISODES = [1, 2, 3, 4].map((n) => episodeId(NARUTO, 1, n))
const film = FILMS[0]!
/** An episode that the Catálogo does not have. */
const UNKNOWN = [7, 9] as const

/** The same numbers each time for a seed. */
const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

const bothServices = async (
  mapped: ReturnType<typeof useAnime>,
  ranged: boolean,
  oneEntry: boolean,
  /** The second service is only read, as Trakt may be, and keeps what it has. */
  readOnly = false,
) => {
  const { scene, simkl } = await mappedScene(mapped, ranged)
  const site: SimklSite = new SimklSite().install()
  site.applies = true
  site.datesUndated = true
  const { connection } = new SimklLogins(site, person)
  const kitsu: FakeService = new FakeService({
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
  /** What she does on Simkl right after the next read of it. */
  const meanwhile = { does: null as (() => void) | null }
  const simklLive = simklService(
    { ...connection, writeToken: connection.accessToken },
    0,
  )
  const engine = makeEngine(
    { ...scene.fixture.vars, ...scene.vars },
    {
      services: [
        failing({
          ...simklLive,
          read: (...args) =>
            Effect.tap(simklLive.read!(...args), () =>
              Effect.sync(() => {
                const { does } = meanwhile
                meanwhile.does = null
                does?.()
              }),
            ),
        }),
        failing({
          ...liveOf(kitsu),
          connection: { ...kitsu.connection, sendsAll: !readOnly },
        }),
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
    meanwhile,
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
        ...(show?.episodes ?? []).map(([season, n]) =>
          season === UNKNOWN[0]
            ? 'episode unknown here'
            : HARBOR_EPISODES[season === 2 ? 2 : n - 1]!,
        ),
        ...(entry?.episodes ?? []).map(([, n]) => `entry ${n}`),
        ...(movie?.status === 'completed' ? ['film'] : []),
        ...(movie?.rating ? [`nota ${film}`] : []),
        ...(show?.rating ? [`nota ${HARBOR}`] : []),
      ])
    },
    /** What Simkl has of one of them: its Nota, or the day of its watch. */
    valueThere: (fact: string) => {
      const id = fact.replace('nota ', '')
      if (fact.startsWith('nota')) return site.find({ imdb: id })?.rating
      if (fact === 'film') return site.find({ imdb: film })?.watchedAt
      const n = Number(/^entry (\d)$/.exec(fact)?.[1])
      const [season, number] =
        fact === 'episode unknown here'
          ? UNKNOWN
          : n
            ? [1, n]
            : fact === HARBOR_EPISODES[2]
              ? [2, 1]
              : [1, HARBOR_EPISODES.indexOf(fact as never) + 1]
      return site
        .find(n ? { simkl } : { imdb: HARBOR })
        ?.episodes?.find((one) => one[0] === season && one[1] === number)?.[2]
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
  /** A title taken out there comes back by the number it had. */
  const numberOf = (imdb: string, first: number) =>
    [...site.known.values()].find(({ ids }) => ids?.imdb === imdb)?.simkl ??
    first
  const harbor = (): SimklItem =>
    site.find({ imdb: HARBOR }) ?? {
      kind: 'shows',
      simkl: numberOf(HARBOR, 501),
      ids: { imdb: HARBOR },
      title: 'Quiet Harbor',
      status: 'watching',
      episodes: [],
    }
  const movieThere = (): SimklItem =>
    site.find({ imdb: film }) ?? {
      kind: 'movies',
      simkl: numberOf(film, 601),
      ids: { imdb: film },
      title: 'Seen',
      status: 'completed',
      watchedAt: now(),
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
  /** She deletes the last play of a title that has another one. */
  const losesPlay = (kind: 'film' | 'episode') => {
    const plays = kitsu
      .all(person)
      .flatMap((one) =>
        one.change === 'watched' && one.title.kind === kind && one.at
          ? [{ title: one.title, at: one.at }]
          : [],
      )
    const [of] = [
      ...Map.groupBy(plays, ({ title }) => JSON.stringify(title)).values(),
    ].filter((own) => own.length > 1)
    const last = of?.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1)
    if (last) kitsu.losesPlay(person, last.title, last.at)
  }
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
    'Simkl: watches an episode unknown here': () => {
      const item = harbor()
      const [season, number] = UNKNOWN
      site.put({
        ...item,
        status: 'watching',
        watchedAt: now(),
        episodes: [...without(item, season, number), [season, number, now()]],
      })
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
    'Simkl: sees the film': () => {
      site.put({ ...movieThere(), status: 'completed', watchedAt: now() })
    },
    'Simkl: sees the film on no day': () => {
      site.put({ ...movieThere(), status: 'completed', watchedAt: null })
    },
    // In one go, so its episodes have no day of their own.
    'Simkl: finishes the show': () => {
      const day = now()
      site.put({
        ...harbor(),
        status: 'completed',
        watchedAt: day,
        episodes: [
          [1, 1, day],
          [1, 2, day],
          [2, 1, day],
          ...(harbor().episodes ?? [])
            .filter(([season]) => season === UNKNOWN[0])
            .map(([season, n]) => [season, n, day] as [number, number, string]),
        ],
      })
    },
    'Simkl: rates the film': () => {
      const item = site.find({ imdb: film })
      if (!item) site.put(movieThere())
      site.rate(item?.simkl ?? movieThere().simkl, 9)
    },
    'Simkl: lists the film': () => {
      if (!site.find({ imdb: film }))
        site.put({ ...movieThere(), status: 'plantowatch', addedAt: now() })
    },
    'Simkl: takes the film back to her list': () => {
      const item = site.find({ imdb: film })
      if (item) site.put({ ...item, status: 'plantowatch', addedAt: now() })
    },
    'Simkl: takes the film out': () => {
      const item = site.find({ imdb: film })
      if (item) site.remove(item.simkl)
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
    'Kitsu: sees the film': () =>
      kitsu.does(person, { change: 'watched', title: movie, at: now() }),
    'Kitsu: unsees the film': () =>
      kitsu.does(person, { change: 'unwatched', title: movie }),
    'Kitsu: loses a play of the film': () => losesPlay('film'),
    'Kitsu: loses a play of an episode': () => losesPlay('episode'),
    'Kitsu: rates the film': () =>
      kitsu.does(person, {
        change: 'rated',
        title: movie,
        rating: one([4, 6]),
        at: now(),
      }),
    'Kitsu: lists the film': () =>
      kitsu.does(person, {
        change: 'state',
        title: movie,
        state: 'planned',
        at: now(),
      }),
    'Kitsu: unlists the show': () =>
      kitsu.does(person, { change: 'unlisted', title: show }),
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

test.each([1, 3])(
  'nor is it taken for one of hers: unmarked here after %i syncs, it leaves Simkl',
  async (syncs) => {
    const { site, run, sync, here, anime, meanwhile } = await bothServices(
      useAnime(),
      false,
      false,
    )
    await sync(2)
    await run(watchlistAdd({ person, film: HARBOR }))
    const episodes = [NARUTO_EPISODES[3]!]
    await run(
      markEpisodes({ person, show: NARUTO, episodes, date: '2026-11-19' }),
    )
    await sync(syncs)
    expect(site.find({ simkl: anime.simkl })?.episodes).toHaveLength(1)
    await run(unmarkEpisodes({ person, episodes }))
    await run(watchlistRemove({ person, film: HARBOR }))
    meanwhile.does = () =>
      site.put({
        kind: 'movies',
        simkl: 78,
        ids: { imdb: FILMS[4]! },
        title: 'Another one',
        status: 'completed',
        watchedAt: '2026-11-19T20:00:00Z',
      })
    await sync(4)
    expect(site.find({ simkl: anime.simkl })?.episodes ?? []).toEqual([])
    expect(site.find({ imdb: HARBOR })).toBeUndefined()
    expect(await here()).toEqual(new Set())
  },
)

const STEPS = 10

// Of the first 200, each of the first three lines fails without one thing: the look at Simkl before a whole title leaves in a
// sync, the same in an undo, and the rule that a new date alone is no edit of hers. A change of the steps changes what each
// seed does: choose them again.
const SEEDS = [
  [32, 33, 41, 43, 48],
  [9, 11, 49, 66],
  [29, 31, 39, 44],
  [0, 5],
].flat()

test.each(SEEDS)(
  'nothing leaves that nobody took out (seed %i)',
  async (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
    const later = (minutes: number) =>
      vi.setSystemTime(Date.now() + minutes * 60_000)
    const random = randomOf(seed)
    const ranged = seed % 2 === 0
    // What each one starts with: a second service that is only read, with some
    // plays of a title, or watches of no day on Simkl.
    const shape = (['', 'plays', 'undated', '', 'plays'] as const)[seed % 5]
    const both = await bothServices(
      useAnime(),
      ranged,
      seed % 4 < 2,
      shape === 'plays',
    )
    const { site, fails, meanwhile, sync, undo, summary } = both
    const { here, there, onKitsu, valueThere } = both
    if (seed % 3 > 0) site.put(both.anime)
    // Without it, Simkl answers with a title nobody can place.
    if (seed % 6 > 0) site.known.set(both.anime.simkl, both.anime)
    const steps = stepsOf(both, random)
    if (shape === 'plays')
      for (const day of ['2026-09-01', '2026-09-15', '2026-10-02'])
        for (const title of [
          { kind: 'film', ids: { imdb: film } } as const,
          {
            kind: 'episode',
            ids: { imdb: HARBOR },
            season: 1,
            number: 1,
          } as const,
        ])
          both.kitsu.does(person, {
            change: 'watched',
            title,
            at: `${day}T20:00:00Z`,
          })
    if (shape === 'undated') {
      void steps['Simkl: finishes the show']!()
      void steps['Simkl: sees the film on no day']!()
    }
    const listed = seed % 3 === 1
    // One that starts with the show in her list is likely to take it out.
    const names = [
      ...Object.keys(steps),
      ...(listed
        ? Array.from({ length: 6 }, (_, i) =>
            i % 2 ? 'unlists the show' : 'lists the show',
          )
        : []),
      ...(shape === 'plays'
        ? Array.from({ length: 6 }, () => [
            'Kitsu: loses a play of the film',
            'Kitsu: loses a play of an episode',
            'Simkl: takes the film out',
            'Simkl: takes the film back to her list',
            'unmarks an episode',
          ]).flat()
        : []),
      ...(shape === 'undated'
        ? Array.from({ length: 8 }, () => [
            'unmarks an episode',
            'Kitsu: unsees the film',
            'undo',
          ]).flat()
        : []),
    ]
    const onSimkl = names.filter((name) => /^Simkl: (?!takes)/.test(name))
    /** What somebody took out, and nobody put back. */
    const out = new Set<string>()
    /** What she put on Simkl herself, which no undo takes. */
    const hers = new Set(there())
    if (listed) await steps['lists the show']!()
    await sync(2)
    /** Older than these tests: an undo takes a watch of hers with no day for one
     * the Finder sent of the same film or episode. */
    const isUndated = (fact: string) =>
      fact === 'film'
        ? valueThere(fact) === null
        : HARBOR_EPISODES.some((id) => id === fact) &&
          site.find({ imdb: HARBOR })?.status === 'completed'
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
      let did = true
      try {
        await steps[name]!()
      } catch (error) {
        // The Finder refuses some, such as a film seen twice.
        refusals.push(String(error))
        did = false
      }
      expect(
        refusals.filter((one) => !/"code":"(?!internal)/.test(one)),
      ).toEqual([])
      const after = [await here(), there(), onKitsu()] as const
      const justOut = new Set<string>()
      for (const [at, had] of before.entries()) {
        const [is, simkl] = [after[at]!, at === 1]
        for (const fact of had)
          if (!is.has(fact)) {
            for (const one of [fact, entryOf(fact), ...heldBy(fact, ranged)]) {
              out.add(one)
              justOut.add(one)
            }
            if (simkl) hers.delete(fact)
          }
        // She may watch there again an episode that it still had.
        const again = simkl && name.startsWith('Simkl: watches')
        for (const fact of is)
          if (!had.has(fact) || (again && !fact.includes('film'))) {
            out.delete(fact)
            for (const one of heldBy(fact, ranged)) out.delete(one)
            if (!had.has(fact)) out.delete(entryOf(fact))
            if (simkl && !had.has(fact)) hers.add(fact)
          }
      }
      // The Finder goes on showing it while a service has a copy.
      if (did && name === 'unsees the film')
        for (const fact of ['film', `nota ${film}`]) {
          out.add(fact)
          justOut.add(fact)
        }
      // What takes a whole title out is where it may cost her something.
      const unlists = name.endsWith('unlists the show')
      /** What she put on Simkl during it, as she put it. */
      const put = new Map<string, unknown>()
      let during: string | undefined
      if (unlists || random() < 0.3) {
        const may = onSimkl.filter(
          (one) => !unlists || /episode|rates the show/.test(one),
        )
        const next = may[Math.floor(random() * may.length)]!
        during = next
        log.push(`(meanwhile) ${during}`)
        meanwhile.does = () => {
          const had = there()
          // By its date alone it can be told from what the Finder sends.
          later(0.1)
          // Simkl's clock goes a minute on with each of her changes.
          site.runUntil(Date.now() - 60_000)
          void steps[next]!()
          for (const fact of there()) {
            // Watched or rated again, it is as new as one that was not there.
            const again =
              (during === 'Simkl: sees the film' && fact === 'film') ||
              (during === 'Simkl: rates the film' && fact === `nota ${film}`)
            if (had.has(fact) && !(again && !undoes)) continue
            if (undoes && isUndated(fact)) continue
            hers.add(fact)
            put.set(fact, valueThere(fact))
            after[1].add(fact)
            // A whole film stays when she watches it again at once with its
            // removal. A Nota or an episode goes alone, with no question
            // before it (#4777), and either may win.
            if (justOut.has(fact) && (undoes || fact !== 'film')) continue
            out.delete(fact)
            for (const one of heldBy(fact, ranged)) out.delete(one)
            out.delete(entryOf(fact))
          }
        }
      }
      for (const fact of undoes ? there() : [])
        if (isUndated(fact)) {
          hers.delete(fact)
          out.add(fact)
        }
      fails.how = how
      const answer = undoes ? await undo() : await sync()
      fails.how = null
      meanwhile.does = null
      later(10)
      await sync(3)
      const [finder, simkl] = [await here(), there()]
      // What the Finder sent at once with hers took its place there, and is its
      // own to undo (#4777).
      for (const [fact, value] of put)
        if (!undoes && valueThere(fact) !== value) hers.delete(fact)
      const said = `${log.join(' > ')}: ${JSON.stringify(answer)}`
      const lost = (had: ReadonlySet<string>, has: ReadonlySet<string>) =>
        [...had].filter((fact) => !has.has(fact) && !out.has(fact))
      // The Finder takes a film with a Nota for seen, and only while it has it.
      const byNota =
        out.has(`nota ${film}`) &&
        !after[1].has('film') &&
        !after[2].has('film')
      expect({
        said,
        finder: lost(after[0], finder).filter(
          (fact) => fact !== 'film' || !byNota,
        ),
      }).toEqual({ said, finder: [] })
      const gone = lost(after[1], simkl).filter(
        (fact) => !undoes || hers.has(fact),
      )
      expect({ said, simkl: gone }).toEqual({ said, simkl: [] })
      // Nor does what is out come back by a step that only takes something out.
      const takes = /takes|unsees|unmarks|unlists|loses/.test(name) && !during
      const back = (had: ReadonlySet<string>, has: ReadonlySet<string>) =>
        [...has].filter((fact) => !had.has(fact))
      expect({
        said,
        // An undo gives back what it took on Simkl, and brings nothing here.
        finder: takes || (undoes && !during) ? back(before[0], finder) : [],
        simkl: takes ? back(before[1], simkl) : [],
      }).toEqual({ said, finder: [], simkl: [] })
      const { undo: record, stopped } = await summary('simkl')
      // Over, and it says how much stayed there.
      const over =
        !undoes ||
        (!record?.running &&
          !record?.changes &&
          (answer?.status !== 'undone' ||
            (record?.stayed ?? 0) === answer.left))
      expect({ said, stopped, over }).toEqual({
        said,
        stopped: null,
        over: true,
      })
      // An undo gives back what the Finder took: that is hers there again.
      for (const fact of simkl)
        if (undoes && !after[1].has(fact)) {
          hers.add(fact)
          if (!finder.has(fact)) out.delete(fact)
        }
      for (const fact of hers) if (!simkl.has(fact)) hers.delete(fact)
      // All said, a sync more has nothing to say, and asks one question.
      const sent = [site.sent.length, both.kitsu.written.length]
      site.asked.length = 0
      await sync()
      expect({
        said,
        sent: [site.sent.length, both.kitsu.written.length],
        asked: site.asked,
      }).toEqual({ said, sent, asked: ['/sync/activities'] })
    }
  },
)
