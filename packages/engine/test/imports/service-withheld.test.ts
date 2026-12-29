// A removal that Simkl cannot be proven to have nothing else of stays here (#4232), and its whole list is not read again for
// it on every sync (#4743). Over `SimklSite`, whose requests are counted.
import { Effect } from 'effect'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  episodeHistory,
  forgetService,
  makeEngine,
  personRate,
  personRatingsOf,
  personSeen,
  personSeenOf,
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
import { useFixture, type Fixture } from '../fixture.ts'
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
const film = FILMS[0]!
const title = { kind: 'film', ids: { imdb: film } } as const
const at = '2026-10-02T21:00:00Z'
const seenFilm: SimklItem = {
  kind: 'movies',
  simkl: 77,
  ids: { imdb: film },
  title: 'Seen',
  status: 'completed',
  watchedAt: at,
}
const simklScene = (
  {
    copy = useFixture,
    vars = {},
    over = (live) => live,
    before = [],
  }: {
    copy?: () => Fixture
    vars?: Record<string, string>
    over?: (live: LiveService) => LiveService
    /** Those the sync takes before Simkl. */
    before?: LiveService[]
  } = {},
  ...others: LiveService[]
) => {
  const fixture = copy()
  const site = new SimklSite().install()
  site.applies = true
  const logins = new SimklLogins(site, person)
  const { connection } = logins
  const engine = makeEngine(
    { ...fixture.vars, ...vars },
    {
      services: [
        ...before,
        over(
          simklService(
            { ...connection, writeToken: connection.accessToken },
            0,
          ),
        ),
        ...others,
      ],
    },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, E>(effect: Parameters<typeof engine.run<A, E>>[0]) =>
    ok(engine.run(effect))
  const sync = async (times = 1) => {
    for (let i = 0; i < times; i++)
      await run(syncServices({ person, asked: true }))
  }
  return {
    fixture,
    site,
    logins,
    run,
    sync,
    there: (imdb = film) => site.find({ imdb }),
    /** The requests of the next sync. */
    asks: async () => {
      site.asked.length = 0
      await sync()
      return site.asked.map((path) => path.replace(/date_from=[^&]*/, 'since'))
    },
  }
}

const kitsuScene = (over?: (live: LiveService) => LiveService) => {
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  return { kitsu, ...simklScene(over && { over }, liveOf(kitsu)) }
}

const SETTLED = ['/sync/activities']
const EPISODES: [number, number, string][] = [
  [1, 1, at],
  [1, 2, at],
]
const listing = { person, film: HARBOR }

// The four that asked for her whole list again each time

test('a film Simkl has by its TMDB number alone goes, by its own number there', async () => {
  const { kitsu, site, sync, asks } = kitsuScene()
  site.put({ ...seenFilm, ids: { tmdb: '9001' } })
  await sync(2)
  kitsu.does(person, { change: 'unwatched', title })
  await sync(3)
  expect(site.find({ simkl: 77 })).toBeUndefined()
  expect(await asks()).toEqual(SETTLED)
})

const rangedAnime = async (mapped: ReturnType<typeof useAnime>) => {
  const { scene, simkl } = await mappedScene(mapped, true)
  const all = simklScene({ copy: () => scene.fixture, vars: scene.vars })
  all.site.put({
    kind: 'anime',
    simkl,
    ids: { mal: '20' },
    title: 'Naruto',
    status: 'watching',
    watchedAt: at,
    episodes: EPISODES,
  })
  const pause = (state: 'paused' | null) =>
    all.run(setShowState({ person, show: NARUTO, state }))
  return { ...all, pause, anime: () => all.site.find({ simkl }) }
}

test('an anime whose episodes cannot be taken out there keeps them after a pause', async () => {
  const { sync, run, asks, pause, anime } = await rangedAnime(useAnime())
  await sync(2)
  const episodes = [1, 2, 3, 4].map((n) => episodeId(NARUTO, 1, n))
  await run(unmarkEpisodes({ person, episodes }))
  await sync()
  await pause('paused')
  await sync()
  expect(anime()?.status).toBe('hold')
  await pause(null)
  await sync(3)
  expect(anime()).toMatchObject({ status: 'watching', episodes: EPISODES })
  expect(await asks()).toEqual(SETTLED)
})

/** A film with a Nota on both, unwatched on the other one and listed here. */
const listedWithNota = async (undone: boolean) => {
  const all = kitsuScene()
  const { kitsu, site, sync, run } = all
  site.put({ ...seenFilm, rating: 8, ratedAt: at })
  await sync(2)
  if (undone) {
    kitsu.does(person, { change: 'unrated', title })
    await sync()
    await run(undoServiceSends({ person, service: 'simkl' }))
  }
  kitsu.does(person, { change: 'unwatched', title })
  await sync()
  await run(watchlistAdd({ person, film }))
  await sync(3)
  return all
}

test.each([false, true])(
  'a film listed here keeps the Nota it has there (after an undone removal: %s)',
  async (undone) => {
    const { asks, there } = await listedWithNota(undone)
    expect(there()).toMatchObject({ status: 'completed', rating: 8 })
    expect(await asks()).toEqual(SETTLED)
  },
)

// What was kept back still goes

test('what Simkl kept goes once she takes out there what was in the way', async () => {
  const { site, asks, there } = await listedWithNota(true)
  expect(await asks()).toEqual(SETTLED)
  site.rate(77, null)
  await asks()
  expect(there()).toMatchObject({ status: 'plantowatch' })
  await asks()
  expect(await asks()).toEqual(SETTLED)
})

test('and once it is taken out here, though nothing moved there', async () => {
  const { kitsu, asks, there } = await listedWithNota(false)
  expect(await asks()).toEqual(SETTLED)
  kitsu.does(person, { change: 'unrated', title })
  await asks()
  expect(there()).toMatchObject({ status: 'plantowatch' })
  expect(there()?.rating ?? null).toBeNull()
  await asks()
  expect(await asks()).toEqual(SETTLED)
})

test('a list that did not come is asked again, though nothing moved', async () => {
  const { site, sync, run, asks, there } = simklScene()
  await run(watchlistAdd(listing))
  await sync(2)
  await run(watchlistRemove(listing))
  site.silent = true
  await sync()
  expect(there(HARBOR)).toBeDefined()
  site.silent = false
  await sync(2)
  expect(there(HARBOR)).toBeUndefined()
  expect(await asks()).toEqual(SETTLED)
})

const LIMITS = `connected-services/${person}/simkl-limits.json`

test('what is remembered lets nothing go, whatever it says', async () => {
  const { fixture, sync, there } = await listedWithNota(false)
  const kept = fixture.docs.read(LIMITS)
  const none = kept.replace('"rated":true', '"rated":false')
  expect(none).not.toBe(kept)
  fixture.docs.write(LIMITS, none)
  await sync(2)
  expect(there()).toMatchObject({ status: 'completed', rating: 8 })
})

test('it goes with the removal, with the connection and with the account', async () => {
  const { fixture, kitsu, site, logins, sync, run, there } =
    await listedWithNota(false)
  const kept = () => fixture.docs.exists(LIMITS) && fixture.docs.read(LIMITS)
  expect(kept()).toContain('withheld')
  await run(watchlistRemove({ person, film }))
  kitsu.does(person, { change: 'watched', title, at })
  await sync(2)
  expect(kept()).not.toContain('withheld')

  kitsu.does(person, { change: 'unwatched', title })
  await sync()
  await run(watchlistAdd({ person, film }))
  await sync(3)
  expect(kept()).toContain('withheld')
  // Another account, which has the same film and lost nothing.
  logins.records.clear()
  site.switchTo(1).put({ ...seenFilm, rating: 8, ratedAt: at })
  await sync()
  expect(there()).toMatchObject({ status: 'completed', rating: 8 })
  await run(forgetService({ person, service: 'simkl' }))
  expect(kept()).toBe(false)
})

// What she does there while the Finder decides

/** A show listed here and on Simkl, unlisted here with a change there since. */
const unlistedShow = async (during: { does: () => void }) => {
  const kitsu = liveOf(
    new FakeService({ id: 'kitsu', sinceCursor: false }).connect(person),
  )
  const all = simklScene(
    {},
    {
      ...kitsu,
      // It is read after Simkl, and before anything is sent.
      read: (...args) => {
        during.does()
        return kitsu.read!(...args)
      },
    },
  )
  const { run, sync, site, there } = all
  await run(watchlistAdd(listing))
  await sync(2)
  await run(watchlistRemove(listing))
  const item = there(HARBOR)!
  site.put({ ...item, title: 'Changed there' })
  return { ...all, item }
}

test('episodes she adds on Simkl between the read and the removal stay', async () => {
  const during = { does: () => {} }
  const { site, sync, there, item } = await unlistedShow(during)
  during.does = () => {
    during.does = () => {}
    site.put({ ...item, status: 'watching', episodes: EPISODES })
  }
  await sync(3)
  expect(there(HARBOR)).toMatchObject({
    status: 'watching',
    episodes: EPISODES,
  })
})

test('a removal costs one question more, and a list only if something moved', async () => {
  const during = { does: () => {} }
  const { site, there, asks } = await unlistedShow(during)
  during.does = () => {
    during.does = () => {}
    site.put({ ...seenFilm, simkl: 78, ids: { imdb: FILMS[1]! } })
  }
  expect(await asks()).toEqual([
    '/sync/activities',
    expect.stringMatching('^/sync/all-items/shows'),
    '/sync/activities',
    '/sync/activities',
    ...['shows', 'movies', 'anime'].map((kind) =>
      expect.stringMatching(`^/sync/all-items/${kind}`),
    ),
    '/sync/activities',
  ])
  expect(there(HARBOR)).toBeUndefined()
})

test('while Simkl keeps moving, nothing goes', async () => {
  const during = { does: () => {} }
  const { site, sync, there } = await unlistedShow(during)
  let activities = 0
  const said = vi.spyOn(site, 'activities')
  const real = () => SimklSite.prototype.activities.call(site)
  said.mockImplementation(() => {
    if (++activities > 1)
      site.put({ ...seenFilm, simkl: 78, ids: { imdb: FILMS[1]! } })
    return real()
  })
  await sync()
  expect(there(HARBOR)).toBeDefined()
  said.mockImplementation(() => real())
  await sync(2)
  expect(there(HARBOR)).toBeUndefined()
})

test('nor when Simkl does not say whether it moved', async () => {
  const { site, sync, there } = await unlistedShow({ does: () => {} })
  const real = () => SimklSite.prototype.activities.call(site)
  let asked = 0
  // One with no stamps is no answer, whatever its status.
  const said = vi
    .spyOn(site, 'activities')
    .mockImplementation(() => (++asked > 1 ? ({} as never) : real()))
  await sync()
  expect([asked, there(HARBOR)?.status]).toEqual([2, 'plantowatch'])
  said.mockImplementation(() => real())
  await sync()
  expect(there(HARBOR)).toBeUndefined()
})

test('an undo keeps what she adds on Simkl right after its read', async () => {
  const during = { does: () => {} }
  const { site, sync, run, there } = simklScene({
    over: (live) => ({
      ...live,
      read: (...args) =>
        Effect.tap(live.read!(...args), () => Effect.sync(() => during.does())),
    }),
  })
  await sync()
  await run(watchlistAdd(listing))
  await sync()
  const item = there(HARBOR)!
  during.does = () => {
    during.does = () => {}
    site.put({ ...item, status: 'watching', episodes: EPISODES })
  }
  await run(undoServiceSends({ person, service: 'simkl' }))
  await sync(2)
  expect(there(HARBOR)?.episodes).toEqual(EPISODES)
})

/** Her second service, read after Simkl and before anything is sent. */
const whileRead = () => {
  const during = { does: () => {} }
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  const live = liveOf(kitsu)
  const all = simklScene(
    {},
    {
      ...live,
      read: (...args) => {
        const { does } = during
        during.does = () => {}
        does()
        return live.read!(...args)
      },
    },
  )
  return { ...all, kitsu, during }
}

test.each(['here', 'on the second service'])(
  'a film listed %s and seen on Simkl meanwhile stays seen there',
  async (where) => {
    const { kitsu, during, site, sync, run, there, asks } = whileRead()
    await sync(2)
    if (where === 'here') await run(watchlistAdd({ person, film }))
    else
      kitsu.does(person, {
        change: 'state',
        title,
        state: 'planned',
        at: '2026-11-19T10:00:00Z',
      })
    during.does = () => {
      site.put(seenFilm)
    }
    await sync()
    expect(there()?.status).toBe('completed')
    await sync(2)
    expect(there()?.status).toBe('completed')
    expect(await run(personSeenOf({ person, films: [film] }))).toHaveProperty(
      film,
    )
    expect(await asks()).toEqual(SETTLED)
  },
)

test('listing films costs one question more in the sync that sends them', async () => {
  const { site, sync, run, asks, there } = simklScene()
  await sync(2)
  for (const id of FILMS.slice(0, 3))
    await run(watchlistAdd({ person, film: id }))
  expect(await asks()).toEqual([...SETTLED, ...SETTLED])
  expect(FILMS.slice(0, 3).map((id) => there(id)?.status)).toEqual(
    Array.from({ length: 3 }, () => 'plantowatch'),
  )
  site.asked.length = 0
  await sync()
  expect(await asks()).toEqual(SETTLED)
})

test('a film waits to be listed while Simkl does not say whether it moved', async () => {
  const { site, sync, run, there } = simklScene()
  await sync(2)
  await run(watchlistAdd({ person, film }))
  const real = () => SimklSite.prototype.activities.call(site)
  let asked = 0
  const said = vi
    .spyOn(site, 'activities')
    .mockImplementation(() => (++asked > 1 ? ({} as never) : real()))
  await sync()
  expect([asked, there()]).toEqual([2, undefined])
  said.mockImplementation(() => real())
  await sync()
  expect(there()?.status).toBe('plantowatch')
})

test.each(['a new Nota', 'a new watch'])(
  '%s on Simkl is not taken for the one that leaves',
  async (what) => {
    const { kitsu, during, site, sync, there } = whileRead()
    site.put({ ...seenFilm, rating: 8, ratedAt: at })
    await sync(2)
    kitsu.does(
      person,
      { change: 'unwatched', title },
      { change: 'unrated', title },
    )
    during.does = () => {
      if (what === 'a new Nota') site.rate(77, 10)
      else site.put({ ...there()!, watchedAt: '2026-11-20T09:00:00Z' })
    }
    await sync()
    expect(there()).toMatchObject(
      what === 'a new Nota'
        ? { status: 'completed', rating: 10 }
        : { status: 'completed', watchedAt: '2026-11-20T09:00:00Z' },
    )
  },
)

const NOW = '2026-11-20T10:00:00Z'
const setNow = (now: string) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
}

/** What the film is in each place after a few syncs, in which nothing moves
 * any more. */
const settles = async ({ sync, run, there, kitsu, asks }: Watched) => {
  for (let i = 0; i < 4; i++) {
    await sync()
    if (vi.isFakeTimers()) vi.setSystemTime(Date.now() + 10 * 60_000)
  }
  const has = async () => ({
    here: {
      seen: film in (await run(personSeenOf({ person, films: [film] }))),
      nota: film in (await run(personRatingsOf({ person, films: [film] }))),
    },
    simkl: {
      seen: there()?.status === 'completed',
      nota: there()?.rating ?? null,
    },
    kitsu: kitsu
      .all(person)
      .map(({ change }) => change)
      .filter((change) => change !== 'state')
      .toSorted(),
  })
  const settled = await has()
  expect(await asks()).toEqual(SETTLED)
  expect(await has()).toEqual(settled)
  return settled
}
type Watched = Omit<ReturnType<typeof kitsuScene>, never>

test.each([
  // The day of a viewing says nothing of when she marked it.
  ['a watch', 'while it is read', '2026-11-20T10:05:00Z'],
  ['a watch of long ago', 'while it is read', '2025-05-01T20:00:00Z'],
  ['a watch', 'after a refusal', '2026-11-20T10:05:00Z'],
])(
  '%s made again on Simkl %s stays everywhere (%s)',
  async (_what, when, again) => {
    setNow(NOW)
    const all = whileRead()
    const { kitsu, during, site, sync, there } = all
    site.put(seenFilm)
    await sync(2)
    kitsu.does(person, { change: 'unwatched', title })
    const rewatch = () => {
      site.put({ ...there()!, watchedAt: again })
    }
    if (when === 'while it is read') during.does = rewatch
    else {
      site.refuses.add('/sync/history/remove')
      await sync()
      site.refuses.clear()
      rewatch()
    }
    expect(await settles(all)).toEqual({
      here: { seen: true, nota: false },
      simkl: { seen: true, nota: null },
      kitsu: ['watched'],
    })
    expect(there()?.watchedAt).toBe(again)
  },
)

test('a Nota given again on Simkl with the same value stays everywhere', async () => {
  setNow(NOW)
  const all = whileRead()
  const { kitsu, during, site, sync } = all
  site.put({ ...seenFilm, rating: 8, ratedAt: at })
  await sync(2)
  kitsu.does(
    person,
    { change: 'unwatched', title },
    { change: 'unrated', title },
  )
  during.does = () => {
    site.runUntil(Date.parse('2026-11-20T10:05:00Z'))
    site.rate(77, 8)
  }
  expect(await settles(all)).toEqual({
    here: { seen: true, nota: true },
    simkl: { seen: true, nota: 8 },
    kitsu: ['rated'],
  })
})

test('an episode watched again on Simkl after a refused removal stays', async () => {
  setNow(NOW)
  const all = whileRead()
  const { kitsu, site, sync, there } = all
  const episode = {
    kind: 'episode',
    ids: { imdb: HARBOR },
    season: 1,
    number: 1,
  } as const
  const show: SimklItem = {
    kind: 'shows',
    simkl: 501,
    ids: { imdb: HARBOR },
    title: 'Quiet Harbor',
    status: 'watching',
    watchedAt: at,
    episodes: EPISODES,
  }
  site.put(show)
  await sync(2)
  kitsu.does(person, { change: 'unwatched', title: episode })
  site.refuses.add('/sync/history/remove')
  await sync()
  site.refuses.clear()
  const again: SimklItem['episodes'] = [
    [1, 1, '2026-11-20T10:05:00Z'],
    [1, 2, at],
  ]
  site.put({ ...show, episodes: again })
  await sync(4)
  expect(there(HARBOR)?.episodes).toEqual(again)
  expect(
    kitsu.all(person).filter(({ change }) => change === 'watched'),
  ).toHaveLength(2)
})

/** The second service before or after Simkl, and what she does there right
 * after Simkl is read. */
const inOrder = (first: boolean) => {
  const after = { does: () => {} }
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  const over = (live: LiveService): LiveService => ({
    ...live,
    read: (...args) =>
      Effect.tap(live.read!(...args), () =>
        Effect.sync(() => {
          const { does } = after
          after.does = () => {}
          does()
        }),
      ),
  })
  const live = liveOf(kitsu)
  const all = first
    ? simklScene({ over, before: [live] })
    : simklScene({ over }, live)
  return { ...all, kitsu, after }
}

test.each([
  ['watched', true],
  ['watched', false],
  ['rated', true],
  ['rated', false],
] as const)(
  'a film taken out here and %s again on Simkl in that sync stays everywhere (the other service first: %s)',
  async (what, first) => {
    setNow(NOW)
    const all = inOrder(first)
    const { kitsu, after, site, sync, run, there } = all
    await run(personSeen({ person, film, watched: '2026-10-02' }))
    await run(personRate({ person, ratings: [{ film, rating: 8 }] }))
    await sync(3)
    expect(there()).toMatchObject({ status: 'completed', rating: 8 })
    expect(kitsu.all(person).map((one) => one.change)).toContain('rated')
    vi.setSystemTime(new Date('2026-11-20T10:04:00Z'))
    await run(unseeFilm({ person, film, undoMs: 0 }))
    after.does = () => {
      site.runUntil(Date.parse('2026-11-20T10:05:00Z'))
      if (what === 'rated') site.rate(there()!.simkl, 9)
      else site.put({ ...there()!, watchedAt: '2026-11-20T10:05:00Z' })
    }
    const { here, simkl, kitsu: other } = await settles(all)
    expect(
      what === 'rated'
        ? [here.nota, simkl.nota === 9, other.includes('rated')]
        : [here.seen, simkl.seen, other.includes('watched')],
    ).toEqual([true, true, true])
  },
)

// A date that changes with no edit of hers

const PLAYS = ['2026-09-01T20:00:00Z', at] as const
/** The film as seen on Simkl, and her second service, which the Finder only reads, with two plays of it. */
const twoPlays = async () => {
  setNow(NOW)
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
    PLAYS.map((day) => ({ change: 'watched', title, at: day })),
  )
  const live = liveOf(kitsu)
  const all = {
    kitsu,
    ...simklScene(
      {},
      { ...live, connection: { ...live.connection, sendsAll: false } },
    ),
  }
  all.site.put(seenFilm)
  await all.sync(2)
  return all
}

test.each([
  ['moved to her list on Simkl', PLAYS[1]],
  ['moved to her list on Simkl', PLAYS[0]],
  ['taken out on Simkl', PLAYS[1]],
])(
  'a film %s stays so when she deletes a play elsewhere (%s)',
  async (how, play) => {
    const all = await twoPlays()
    const { kitsu, site, sync, there } = all
    if (how === 'taken out on Simkl') site.remove(77)
    else site.put({ ...there()!, status: 'plantowatch', addedAt: NOW })
    vi.setSystemTime(Date.now() + 10 * 60_000)
    await sync(2)
    vi.setSystemTime(Date.now() + 10 * 60_000)
    const before = there()?.status
    kitsu.losesPlay(person, title, play)
    const { here, simkl } = await settles(all)
    expect([here.seen, simkl.seen]).toEqual([false, false])
    expect(there()?.status).toBe(before)
  },
)

test('an episode unmarked here stays so when she deletes a play of it elsewhere', async () => {
  setNow(NOW)
  const episode = {
    kind: 'episode',
    ids: { imdb: HARBOR },
    season: 1,
    number: 1,
  } as const
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
    PLAYS.map((day) => ({ change: 'watched', title: episode, at: day })),
  )
  const live = liveOf(kitsu)
  const { site, sync, run, there } = simklScene(
    {},
    { ...live, connection: { ...live.connection, sendsAll: false } },
  )
  await sync(2)
  expect(there(HARBOR)?.episodes).toHaveLength(1)
  site.put({ ...there(HARBOR)!, episodes: EPISODES })
  await sync(2)
  await run(unmarkEpisodes({ person, episodes: ['tt9050711'] }))
  await sync(2)
  vi.setSystemTime(Date.now() + 10 * 60_000)
  kitsu.losesPlay(person, episode, PLAYS[1])
  await sync(3)
  expect(there(HARBOR)?.episodes?.map(([, n]) => n)).toEqual([2])
  expect(JSON.stringify(await run(episodeHistory(person)))).not.toContain(
    'tt9050711',
  )
})

test.each([
  [77, 78],
  [78, 77],
])(
  'a film with two entries on Simkl (%i and %i) stays unseen as she takes one out by hand',
  async (newer, older) => {
    setNow(NOW)
    const all = kitsuScene()
    const { kitsu, site, sync } = all
    site.put(
      { ...seenFilm, simkl: older, watchedAt: PLAYS[0] },
      { ...seenFilm, simkl: newer, watchedAt: PLAYS[1] },
    )
    await sync(2)
    kitsu.does(person, { change: 'unwatched', title })
    await sync(2)
    vi.setSystemTime(Date.now() + 10 * 60_000)
    if (site.find({ simkl: newer })) site.remove(newer)
    const { here, kitsu: other } = await settles(all)
    expect([here.seen, other]).toEqual([false, []])
  },
)

test.each([
  ['undated', false],
  ['undated', true],
  ['dated', false],
] as const)(
  'an episode an undo puts back on Simkl stays out here (%s, dated by Simkl: %s)',
  async (how, itself) => {
    setNow(NOW)
    const { kitsu, site, sync, run, there } = kitsuScene()
    site.put({
      kind: 'shows',
      simkl: 501,
      ids: { imdb: HARBOR },
      title: 'Quiet Harbor',
      status: how === 'undated' ? 'completed' : 'watching',
      watchedAt: at,
      episodes: [
        [1, 1, how === 'undated' ? at : PLAYS[0]],
        [1, 2, at],
      ],
    })
    await sync(2)
    const later = () => vi.setSystemTime(Date.now() + 10 * 60_000)
    later()
    await run(unmarkEpisodes({ person, episodes: ['tt9050711'] }))
    await sync(2)
    later()
    site.datesUndated = itself
    await run(undoServiceSends({ person, service: 'simkl' }))
    for (let i = 0; i < 4; i++) {
      later()
      await sync()
    }
    expect(
      there(HARBOR)
        ?.episodes?.map(([, n]) => n)
        .toSorted(),
    ).toEqual([1, 2])
    expect(JSON.stringify(await run(episodeHistory(person)))).not.toContain(
      'tt9050711',
    )
    expect(
      kitsu.all(person).filter(({ change }) => change === 'watched'),
    ).toHaveLength(1)
  },
)

test('a film with no day that an undo puts back on Simkl, which dates it, stays out here', async () => {
  setNow(NOW)
  const all = kitsuScene()
  const { kitsu, site, sync, run } = all
  site.put({ ...seenFilm, watchedAt: null })
  await sync(2)
  kitsu.does(person, { change: 'unwatched', title })
  await sync(2)
  vi.setSystemTime(Date.now() + 10 * 60_000)
  site.datesUndated = true
  await run(undoServiceSends({ person, service: 'simkl' }))
  vi.setSystemTime(Date.now() + 10 * 60_000)
  expect(await settles(all)).toEqual({
    here: { seen: false, nota: false },
    simkl: { seen: true, nota: null },
    kitsu: [],
  })
})

test('a removal of the same read as a new watch wins, as before', async () => {
  setNow(NOW)
  const all = kitsuScene()
  const { kitsu, site, sync, there } = all
  site.put(seenFilm)
  await sync(2)
  vi.setSystemTime(Date.now() + 10 * 60_000)
  site.put({ ...there()!, watchedAt: '2026-11-20T10:05:00Z' })
  kitsu.does(person, { change: 'unwatched', title })
  expect(await settles(all)).toMatchObject({
    here: { seen: false },
    simkl: { seen: false },
    kitsu: [],
  })
})

test('a watch made while Simkl is read stays, though the second list does not come', async () => {
  setNow(NOW)
  const all = whileRead()
  const { kitsu, during, site, sync, there } = all
  site.put(seenFilm)
  await sync(2)
  kitsu.does(person, { change: 'unwatched', title })
  during.does = () => {
    site.put({ ...there()!, watchedAt: '2026-11-20T10:05:00Z' })
    site.silent = true
  }
  await sync()
  site.silent = false
  expect(await settles(all)).toMatchObject({
    here: { seen: true },
    simkl: { seen: true },
    kitsu: ['watched'],
  })
})

test('an entry taken out on Simkl while it is read is no new watch of the other one', async () => {
  setNow(NOW)
  const all = whileRead()
  const { kitsu, during, site, sync } = all
  site.put(
    { ...seenFilm, simkl: 77, watchedAt: PLAYS[1] },
    { ...seenFilm, simkl: 78, watchedAt: PLAYS[0] },
  )
  await sync(2)
  kitsu.does(person, { change: 'unwatched', title })
  during.does = () => site.remove(77)
  expect(await settles(all)).toMatchObject({ here: { seen: false }, kitsu: [] })
})

test('episodes with no day that an undo puts back stay out here when Simkl gives them one', async () => {
  setNow(NOW)
  const { site, sync, run, there } = kitsuScene()
  const show: SimklItem = {
    kind: 'shows',
    simkl: 501,
    ids: { imdb: HARBOR },
    title: 'Quiet Harbor',
    status: 'completed',
    watchedAt: at,
    episodes: EPISODES,
  }
  site.put(show)
  await sync(2)
  const later = () => vi.setSystemTime(Date.now() + 10 * 60_000)
  const episodes = ['tt9050711', 'tt9050712']
  await run(unmarkEpisodes({ person, episodes }))
  await sync(2)
  later()
  await run(undoServiceSends({ person, service: 'simkl' }))
  // It has them as finished in one go again, and then she watches another one.
  const day = '2026-11-20T10:10:00Z'
  const both = EPISODES.map(([season, n]) => [season, n, day] as const)
  site.put({ ...show, watchedAt: day, episodes: both.map((one) => [...one]) })
  await sync(2)
  later()
  const last = '2026-11-20T10:20:00Z'
  site.put({
    ...there(HARBOR)!,
    status: 'watching',
    watchedAt: last,
    episodes: [
      ...both.map((one) => [...one] as [number, number, string]),
      [2, 1, last],
    ],
  })
  for (let i = 0; i < 3; i++) {
    later()
    await sync()
  }
  const history = JSON.stringify(await run(episodeHistory(person)))
  expect(episodes.filter((id) => history.includes(id))).toEqual([])
  expect(history).toContain('tt9050713')
  expect(there(HARBOR)?.episodes).toHaveLength(3)
})

test('a film with no day kept back for its Nota comes back once she watches it on Simkl', async () => {
  setNow(NOW)
  const all = kitsuScene()
  const { kitsu, site, sync, there } = all
  site.put({ ...seenFilm, watchedAt: null, rating: 8, ratedAt: at })
  await sync(2)
  kitsu.does(person, { change: 'unwatched', title })
  await sync(2)
  expect(there()?.status).toBe('completed')
  site.put({ ...there()!, watchedAt: '2026-11-20T10:05:00Z' })
  expect(await settles(all)).toEqual({
    here: { seen: true, nota: true },
    simkl: { seen: true, nota: 8 },
    kitsu: ['rated', 'watched'],
  })
})

test('the date Simkl gives to a watch of the Finder is no edit of hers', async () => {
  setNow(NOW)
  const all = whileRead()
  const { kitsu, site, sync, run, there } = all
  await sync(2)
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await sync()
  // Kitsu tells what it took, and Simkl does not.
  site.answers.push(Response.json({ error: 'down' }, { status: 400 }))
  await sync()
  // Taken out here while Simkl, which has it with a date of its own, answers no read.
  site.put({ ...there()!, watchedAt: '2026-10-02T12:34:00Z' })
  kitsu.does(person, { change: 'unwatched', title })
  site.answers.push(Response.json({ error: 'down' }, { status: 400 }))
  await sync()
  vi.setSystemTime(Date.now() + 10 * 60_000)
  expect(await settles(all)).toEqual({
    here: { seen: false, nota: false },
    simkl: { seen: false, nota: null },
    kitsu: [],
  })
})

test('a Nota taken out on Simkl holds nothing back there', async () => {
  const all = whileRead()
  const { kitsu, site, sync, there } = all
  site.put({ ...seenFilm, rating: 8, ratedAt: at })
  await sync(2)
  site.put({ ...there()!, watchedAt: '2026-10-03T21:00:00Z' })
  site.rate(77, null)
  kitsu.does(person, { change: 'unwatched', title })
  await sync(3)
  expect(there()).toBeUndefined()
  expect(await settles(all)).toMatchObject({ here: { seen: false }, kitsu: [] })
})

test('nor that of a show', async () => {
  const { site, sync, run, there, asks } = simklScene()
  await run(watchlistAdd(listing))
  await sync(2)
  site.rate(there(HARBOR)!.simkl, 8)
  await sync(2)
  site.put({ ...there(HARBOR)!, title: 'Changed there' })
  site.rate(there(HARBOR)!.simkl, null)
  await run(watchlistRemove(listing))
  await sync(3)
  expect(there(HARBOR)).toBeUndefined()
  expect(await asks()).toEqual(SETTLED)
})

test.each(['a show', 'an episode of a show'])(
  'a film taken out on Simkl leaves, though %s there has its TMDB number',
  async (what) => {
    const { site, sync, run, there } = simklScene()
    const ids = { imdb: film, tmdb: '9001' }
    site.put({ ...seenFilm, ids })
    await sync(2)
    await run(personRate({ person, ratings: [{ film, rating: 4 }] }))
    // The second one tells what Simkl took.
    await sync(2)
    expect(there()?.rating).toBe(4)
    site.remove(77)
    site.put({
      kind: 'shows',
      simkl: 501,
      ids: { imdb: HARBOR, tmdb: '9001' },
      title: 'Quiet Harbor',
      status: 'watching',
      rating: 7,
      ratedAt: at,
      episodes: what === 'a show' ? [] : EPISODES,
    })
    await sync(3)
    expect(
      Object.keys(await run(personRatingsOf({ person, films: [film] }))),
    ).toEqual([])
    expect(there()).toBeUndefined()
  },
)

test('what is kept back is not read again for a change of another title', async () => {
  const { site, run, asks, there } = await listedWithNota(false)
  expect(await asks()).toEqual(SETTLED)
  // The Finder sends one, and she takes another out there.
  await run(personSeen({ person, film: FILMS[1]!, watched: '2026-10-02' }))
  await asks()
  const since = expect.stringMatching('^/sync/all-items/movies.*since$')
  expect(await asks()).toEqual([...SETTLED, since])
  site.put({ ...seenFilm, simkl: 78, ids: { imdb: FILMS[2]! } })
  await asks()
  site.remove(78)
  expect(await asks()).toEqual([
    ...SETTLED,
    '/sync/all-items?extended=simkl_ids_only',
  ])
  expect(there()).toMatchObject({ status: 'completed', rating: 8 })
  // Its own change still lets it go.
  site.rate(77, null)
  await asks()
  expect(there()).toMatchObject({ status: 'plantowatch' })
})

// Smaller

test.each(['planned', 'paused'] as const)(
  'a show unlisted elsewhere is not marked as being watched on a Simkl whose list came in part (%s)',
  async (state) => {
    const { kitsu, site, sync, there, asks } = kitsuScene()
    for (const list of ['shows', 'plantowatch', 'hold']) site.tooLong.add(list)
    const status = state === 'planned' ? 'plantowatch' : 'hold'
    site.put({
      kind: 'shows',
      simkl: 501,
      ids: { imdb: HARBOR },
      title: 'Quiet Harbor',
      status,
      episodes: [],
    })
    await sync(2)
    const show = { kind: 'show', ids: { imdb: HARBOR } } as const
    kitsu.does(person, { change: 'unlisted', title: show })
    await sync(3)
    expect(there(HARBOR)?.status).toBe(status)
    expect(await asks()).toEqual(SETTLED)
  },
)

test('a Nota that comes from Simkl after a removal, with an older date, loses to it', async () => {
  const { kitsu, site, sync, run, there, asks } = kitsuScene()
  site.put({ ...seenFilm, rating: 8, ratedAt: at })
  await sync(2)
  kitsu.does(person, { change: 'unrated', title })
  await sync(2)
  expect(there()?.rating).toBeNull()
  // Rated on a phone that was offline since before she took it out.
  site.put({ ...there()!, rating: 6, ratedAt: '2026-10-03T21:00:00Z' })
  await sync(3)
  expect(there()?.rating).toBeNull()
  expect(await run(personRatingsOf({ person, films: [film] }))).toEqual({})
  expect(kitsu.all(person).map(({ change }) => change)).not.toContain('rated')
  expect(await asks()).toEqual(SETTLED)
})
