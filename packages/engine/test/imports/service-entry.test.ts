// A title is one entry on Simkl (#4232): what the Finder writes there, and takes back, never costs her more than it says. Over
// `SimklSite`, which applies each write as Simkl's documentation says.
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  episodeHistory,
  makeEngine,
  markEpisodes,
  personRate,
  personSeen,
  personSeenOf,
  serviceSummary,
  setShowState,
  simklService,
  showStates,
  syncService,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
  watchlistAdd,
  watchlistRemove,
  type LiveService,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import {
  SimklLogins,
  SimklSite,
  type SimklItem,
} from '../sources/simkl-site.ts'
import { besidesState, FakeService } from '../sources/fake-service.ts'
import { FILMS, liveOf, ok, person, rated, watched } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const HARBOR = 'tt9050701'
const EPISODES = ['tt9050711', 'tt9050712', 'tt9050713'] as const
const film = FILMS[0]!
const harbor: SimklItem = {
  kind: 'shows',
  simkl: 501,
  ids: { imdb: HARBOR },
  title: 'Quiet Harbor',
  year: 2019,
  status: 'watching',
  watchedAt: '2026-10-02T21:00:00Z',
  episodes: [
    [1, 1, '2026-10-01T21:00:00Z'],
    [1, 2, '2026-10-02T21:00:00Z'],
  ],
}

const useSimkl = (...others: LiveService[]) => {
  const fixture = useFixture()
  const site = new SimklSite().install()
  site.applies = true
  const logins = new SimklLogins(site, person)
  const { connection } = logins
  const engine = makeEngine(fixture.vars, {
    services: [
      simklService({ ...connection, writeToken: connection.accessToken }, 0),
      ...others,
    ],
  })
  onTestFinished(() => engine.dispose())
  const run = <A, E>(effect: Parameters<typeof engine.run<A, E>>[0]) =>
    ok(engine.run(effect))
  return {
    fixture,
    site,
    logins,
    run,
    there: (imdb = HARBOR) => site.find({ imdb }),
    /** What went there since the last time. */
    sent: () =>
      site.sent.splice(0).map(({ path }) => path.replace('/sync/', '')),
    sync: async (times = 1) => {
      for (let i = 0; i < times; i++)
        await run(syncServices({ person, asked: true }))
    },
    history: async () => {
      const all = JSON.stringify(await run(episodeHistory(person)))
      return EPISODES.filter((id) => all.includes(id))
    },
    mark: (episodes: readonly string[], date = '2026-11-19') =>
      run(
        markEpisodes({ person, show: HARBOR, episodes: [...episodes], date }),
      ),
    pause: (state: 'paused' | null) =>
      run(setShowState({ person, show: HARBOR, state })),
    undo: () => run(undoServiceSends({ person, service: 'simkl' })),
    summary: () => run(serviceSummary({ person, service: 'simkl' })),
  }
}

// What the Finder sends

test('a pause that ends in the Finder leaves her episodes on Simkl', async () => {
  const { site, sync, pause, history, there, sent } = useSimkl()
  site.put({ ...harbor, rating: 9, ratedAt: '2026-10-02T21:00:00Z' })
  await sync(2)
  await pause('paused')
  await sync()
  expect(there()?.status).toBe('hold')
  sent()
  await pause(null)
  await sync(3)
  expect(sent()).toEqual(['add-to-list'])
  expect(there()).toMatchObject({ status: 'watching', rating: 9 })
  expect(there()?.episodes).toHaveLength(2)
  expect(await history()).toEqual(EPISODES.slice(0, 2))
})

test('so does one that ends as she watches the next episode', async () => {
  const { sync, pause, mark, history, there } = useSimkl()
  await mark(EPISODES.slice(0, 2))
  await sync(2)
  await pause('paused')
  await sync()
  await mark([EPISODES[2]], '2026-11-20')
  await sync(3)
  expect(there()).toMatchObject({ status: 'watching' })
  expect(there()?.episodes).toHaveLength(3)
  expect(await history()).toEqual(EPISODES)
})

test('an older episode marked during a pause does not end it', async () => {
  const { site, sync, mark, pause, run, there } = useSimkl()
  site.put(harbor)
  await sync(2)
  await pause('paused')
  await sync(2)
  await mark([EPISODES[2]], '2026-09-01')
  await sync(3)
  expect(there()?.status).toBe('hold')
  expect(JSON.stringify(await run(showStates({ person })))).toContain('paused')
  expect(there()?.episodes).toHaveLength(3)
})

test('a show in her watchlist stays there as she starts it, and leaves it with its episodes kept', async () => {
  const { sync, run, mark, history, there, fixture } = useSimkl()
  await run(watchlistAdd({ person, film: HARBOR }))
  await sync()
  expect(there()?.status).toBe('plantowatch')
  await mark([EPISODES[0]])
  await sync(3)
  // Simkl moved it by itself: that is no edit of hers.
  expect(there()?.status).toBe('watching')
  expect(fixture.docs.read(`people/${person}.md`)).toContain(HARBOR)
  await run(watchlistRemove({ person, film: HARBOR }))
  await sync(3)
  expect(there()?.episodes).toHaveLength(1)
  expect(await history()).toEqual([EPISODES[0]])
})

test('a show with nothing else leaves Simkl with the watchlist', async () => {
  const { sync, run, there } = useSimkl()
  await run(watchlistAdd({ person, film: HARBOR }))
  await sync(2)
  await run(watchlistRemove({ person, film: HARBOR }))
  await sync(2)
  expect(there()).toBeUndefined()
})

test('the last episode unmarked leaves the show, and an episode the Catálogo does not have keeps it whole', async () => {
  const { site, sync, run, pause, there } = useSimkl()
  site.put({ ...harbor, episodes: [[7, 9, '2026-10-01T21:00:00Z']] })
  await sync(2)
  await pause('paused')
  await sync()
  await pause(null)
  await sync(2)
  expect(there()).toMatchObject({ status: 'watching' })
  expect(there()?.episodes).toHaveLength(1)
  await run(unmarkEpisodes({ person, episodes: [EPISODES[0]] }))
  await sync()
  expect(there()?.episodes).toHaveLength(1)
})

const useKitsu = () => {
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  return { kitsu, ...useSimkl(liveOf(kitsu)) }
}
const title = { kind: 'film', ids: { imdb: film } } as const
const seenOnSimkl: SimklItem = {
  kind: 'movies',
  simkl: 77,
  ids: { imdb: film },
  title: 'Seen',
  status: 'completed',
  watchedAt: '2026-10-02T21:00:00Z',
}

test.each(['planned', 'left', 'watching', 'paused'] as const)(
  'a film she has seen is not moved out of it by a state of another service (%s)',
  async (state) => {
    const { kitsu, site, sync, there, run } = useKitsu()
    site.put({ ...seenOnSimkl, rating: 8, ratedAt: '2026-10-02T21:00:00Z' })
    await sync(2)
    kitsu.does(person, {
      change: 'state',
      title,
      state,
      at: '2026-11-19T10:00:00Z',
    })
    await sync(3)
    expect(there(film)).toMatchObject({ status: 'completed', rating: 8 })
    expect(await run(personSeenOf({ person, films: [film] }))).toHaveProperty(
      film,
    )
  },
)

test('a film with only a state, or only a Nota, on another service is not marked as seen on Simkl', async () => {
  const { kitsu, sync, there } = useKitsu()
  kitsu.does(
    person,
    { change: 'state', title, state: 'watching', at: null },
    rated(FILMS[1]!, 7),
  )
  await sync(3)
  expect([there(film), there(FILMS[1])]).toEqual([undefined, undefined])
})

test('a film unwatched on another service keeps the Nota she has on Simkl', async () => {
  const { kitsu, site, sync, there } = useKitsu()
  site.put({ ...seenOnSimkl, rating: 8, ratedAt: '2026-10-02T21:00:00Z' })
  await sync(2)
  expect(besidesState(kitsu.list(person))).toHaveLength(2)
  kitsu.does(person, { change: 'unwatched', title })
  await sync(3)
  expect(there(film)).toMatchObject({ rating: 8 })
})

test('a show finished on another service marks no episode on Simkl', async () => {
  const { kitsu, site, sync, there, history } = useKitsu()
  site.put(harbor)
  await sync(2)
  kitsu.does(person, {
    change: 'state',
    title: { kind: 'show', ids: { imdb: HARBOR } },
    state: 'completed',
    at: '2026-11-19T10:00:00Z',
  })
  await sync(3)
  expect(there()?.status).toBe('watching')
  expect(await history()).toHaveLength(2)
})

test('the list Simkl puts a title in by itself goes to no other service', async () => {
  const { kitsu, sync, run, there } = useKitsu()
  await run(personRate({ person, ratings: [{ film: HARBOR, rating: 4 }] }))
  await sync(3)
  expect(there()).toMatchObject({ status: 'watching', rating: 4 })
  expect(kitsu.list(person).map(({ change }) => change)).toEqual(['rated'])
})

test('what the Finder sent is no loss when Simkl names it by its own number', async () => {
  const { sync, run, summary, site } = useSimkl()
  await sync()
  for (const id of FILMS.slice(0, 4))
    await run(personSeen({ person, film: id, watched: '2026-10-02' }))
  await sync(3)
  expect((await summary()).stopped).toBeNull()
  // Gone from there, they are.
  for (const id of FILMS.slice(0, 4))
    site.remove(site.find({ imdb: id })!.simkl)
  await sync()
  expect((await summary()).stopped).toMatchObject({ titles: 4, of: 4 })
})

test.each(['an episode', 'a Nota'])(
  'what she does on Simkl after the read is not taken out with the rest (%s)',
  async (what) => {
    const meanwhile = { does: () => {} }
    const kitsu = liveOf(
      new FakeService({ id: 'kitsu', sinceCursor: false }).connect(person),
    )
    const { site, sync, run, there } = useSimkl({
      ...kitsu,
      // It is read after Simkl, and before anything is sent.
      read: (...args) => {
        meanwhile.does()
        return kitsu.read!(...args)
      },
    })
    await run(watchlistAdd({ person, film: HARBOR }))
    await sync(2)
    await run(watchlistRemove({ person, film: HARBOR }))
    const item = there()!
    meanwhile.does = () => {
      meanwhile.does = () => {}
      if (what === 'a Nota') site.rate(item.simkl, 9)
      else site.put({ ...harbor, simkl: item.simkl })
    }
    await sync(3)
    expect(there()).toMatchObject(
      what === 'a Nota' ? { rating: 9 } : { episodes: harbor.episodes },
    )
  },
)

test('nothing goes for good when Simkl does not say what it has', async () => {
  const { site, sync, run, there } = useSimkl()
  await run(watchlistAdd({ person, film: HARBOR }))
  await sync(2)
  await run(watchlistRemove({ person, film: HARBOR }))
  site.silent = true
  await sync()
  expect(there()).toBeDefined()
  site.silent = false
  await sync()
  expect(there()).toBeUndefined()
})

// What an undo takes back

test('undoing the watch of a film she rated there since leaves both', async () => {
  const { site, sync, run, undo, there, summary } = useSimkl()
  await sync()
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await sync()
  site.rate(there(film)!.simkl, 10)
  expect(await undo()).toEqual({ status: 'undone', undone: 0, left: 1 })
  expect(there(film)).toMatchObject({ status: 'completed', rating: 10 })
  expect((await summary()).undo).toMatchObject({
    changes: 0,
    running: false,
    stayed: 1,
  })
  await sync(2)
  expect(there(film)).toMatchObject({ rating: 10 })
})

test('undoing a show she went on with takes out only what the Finder sent', async () => {
  const { site, sync, mark, pause, undo, there } = useSimkl()
  await mark([EPISODES[0]])
  await pause('paused')
  await sync()
  const own = there()!
  expect(own.status).toBe('hold')
  site.put({
    ...own,
    episodes: [...own.episodes!, [1, 2, '2026-11-19T12:00:00Z']],
  })
  site.rate(own.simkl, 10)
  expect(await undo()).toEqual({ status: 'undone', undone: 2, left: 0 })
  expect(there()).toMatchObject({ rating: 10, status: 'watching' })
  expect(there()?.episodes).toEqual([[1, 2, '2026-11-19T12:00:00Z']])
  await sync(2)
  expect(there()?.episodes).toHaveLength(1)
})

test('undoing takes a title out when all of it came from the Finder', async () => {
  const { sync, run, mark, undo, there, history } = useSimkl()
  await run(personRate({ person, ratings: [{ film, rating: 4 }] }))
  await mark([EPISODES[0]])
  await sync()
  expect(there(film)).toMatchObject({ rating: 4, status: 'completed' })
  expect(await undo()).toEqual({ status: 'undone', undone: 3, left: 0 })
  expect([there(film), there()]).toEqual([undefined, undefined])
  await sync(3)
  expect([there(film), there()]).toEqual([undefined, undefined])
  expect(await history()).toEqual([EPISODES[0]])
})

test('undoing puts a film and a show back in the list they were in', async () => {
  const { site, sync, run, mark, undo, there } = useSimkl()
  site.put(
    { ...seenOnSimkl, status: 'plantowatch', watchedAt: null },
    { ...harbor, status: 'plantowatch', episodes: [], watchedAt: null },
  )
  await sync(2)
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await mark([EPISODES[0]])
  await sync()
  expect([there(film)?.status, there()?.status]).toEqual([
    'completed',
    'watching',
  ])
  expect(await undo()).toEqual({ status: 'undone', undone: 4, left: 0 })
  expect([there(film)?.status, there()?.status]).toEqual([
    'plantowatch',
    'plantowatch',
  ])
  expect(there()?.episodes).toEqual([])
})

test('an undo ends when Simkl does not say all of a title, and the sync goes on', async () => {
  const { site, sync, run, mark, undo, summary, there } = useSimkl()
  // A finished show, whose list leaves out episodes it counts.
  site.put({ ...harbor, status: 'completed', watched_episodes_count: 5 })
  await sync(2)
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  site.applies = false
  await mark([EPISODES[2]])
  await sync()
  site.applies = true
  expect(await undo()).toMatchObject({ status: 'undone', left: 1 })
  expect((await summary()).undo).toMatchObject({
    changes: 0,
    running: false,
    stayed: 1,
  })
  expect(there()?.episodes).toHaveLength(2)
  site.put({ ...seenOnSimkl, simkl: 78, ids: { imdb: FILMS[5]! } })
  await sync()
  expect(
    await run(personSeenOf({ person, films: [FILMS[5]!] })),
  ).toHaveProperty(FILMS[5]!)
})

test.each(['paused', 'listed'] as const)(
  'what an undo gave back stays when a state that came later goes (%s)',
  async (how) => {
    const { site, sync, run, pause, undo, there } = useSimkl()
    site.put(harbor)
    await sync()
    await run(unmarkEpisodes({ person, episodes: EPISODES.slice(0, 2) }))
    await sync()
    expect(there()?.episodes).toEqual([])
    await undo()
    expect(there()?.episodes).toEqual(harbor.episodes)
    const list = { person, film: HARBOR }
    await (how === 'paused' ? pause('paused') : run(watchlistAdd(list)))
    await sync()
    await (how === 'paused' ? pause(null) : run(watchlistRemove(list)))
    await sync(2)
    expect(there()).toMatchObject({
      status: 'watching',
      episodes: harbor.episodes,
    })
  },
)

test('so does the Nota of a film that is then unwatched on another service', async () => {
  const { kitsu, site, sync, undo, there } = useKitsu()
  site.put({ ...seenOnSimkl, rating: 8, ratedAt: '2026-10-02T21:00:00Z' })
  await sync(2)
  kitsu.does(person, { change: 'unrated', title })
  await sync()
  expect(there(film)?.rating).toBeNull()
  await undo()
  expect(there(film)?.rating).toBe(8)
  kitsu.does(person, { change: 'unwatched', title })
  await sync(3)
  expect(there(film)).toMatchObject({ status: 'completed', rating: 8 })
})

test('an episode watched again after an undone removal comes in, whatever its day', async () => {
  const { site, sync, run, undo, there, history } = useSimkl()
  site.put(harbor)
  await sync()
  await run(unmarkEpisodes({ person, episodes: EPISODES.slice(0, 2) }))
  await sync()
  await undo()
  await sync(2)
  // What it gave back is no news.
  expect(await history()).toEqual([])
  const [, second] = harbor.episodes!
  site.put({ ...there()!, episodes: [[1, 1, '2026-10-09T21:00:00Z'], second!] })
  await sync(2)
  expect(await history()).toEqual([EPISODES[0]])
  expect(there()?.episodes).toHaveLength(2)
})

test('an undo right after a send that failed halfway waits for it, and takes all of it', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { site, sync, run, undo, summary, there } = useSimkl()
  await sync()
  const films = FILMS.slice(0, 5)
  await run(
    personRate({ person, ratings: films.map((film) => ({ film, rating: 4 })) }),
  )
  // The history lands, and then the ratings are refused.
  site.refuses.add('/sync/ratings')
  await sync()
  site.refuses.clear()
  expect(films.map((id) => there(id)?.rating ?? null)).toEqual(
    films.map(() => null),
  )
  expect(await undo()).toEqual({ status: 'running' })
  // Not even many syncs meanwhile wear it out.
  await sync(4)
  expect((await summary()).undo).toMatchObject({ changes: 10, running: true })
  vi.setSystemTime(Date.now() + 10 * 60_000)
  await sync(2)
  expect((await summary()).undo).toBeNull()
  expect(films.map((id) => there(id))).toEqual(films.map(() => undefined))
})

test('a film sent before, whose second send is refused, is undone whole', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { site, sync, run, undo, there } = useSimkl()
  await sync()
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await sync()
  await run(personRate({ person, ratings: [{ film, rating: 4 }] }))
  site.refuses.add('/sync/ratings')
  await sync()
  site.refuses.clear()
  expect(await undo()).toEqual({ status: 'running' })
  vi.setSystemTime(Date.now() + 10 * 60_000)
  expect(await undo()).toEqual({ status: 'undone', undone: 2, left: 0 })
  expect(there(film)).toBeUndefined()
})

test('a film rated again after an undo comes with its watch, and the next undo takes both', async () => {
  const { sync, run, undo, there } = useSimkl()
  await sync()
  const rate = (rating: number) =>
    run(personRate({ person, ratings: [{ film, rating }] }))
  await rate(4)
  await sync()
  expect(await undo()).toEqual({ status: 'undone', undone: 2, left: 0 })
  await rate(3)
  await sync(2)
  expect(there(film)).toMatchObject({ status: 'completed', rating: 3 })
  expect(await undo()).toEqual({ status: 'undone', undone: 2, left: 0 })
  expect(there(film)).toBeUndefined()
})

test('a film Simkl says is not out yet keeps the watch it was rated with', async () => {
  const { site, sync, run, there } = useSimkl()
  site.unreleased.add(film)
  await run(personRate({ person, ratings: [{ film, rating: 4 }] }))
  await sync(3)
  expect(there(film)).toMatchObject({ status: 'completed', rating: 4 })
  expect(await run(personSeenOf({ person, films: [film] }))).toHaveProperty(
    film,
  )
})

test('a show Simkl files as finished for its Nota says so to no other service', async () => {
  const { kitsu, site, sync, run, there } = useKitsu()
  site.oneEpisode.add(HARBOR)
  await run(personRate({ person, ratings: [{ film: HARBOR, rating: 4 }] }))
  await sync(3)
  expect(there()).toMatchObject({ status: 'completed', rating: 4 })
  expect(kitsu.list(person).map(({ change }) => change)).toEqual(['rated'])
})

test('what she did just before the undo, not sent yet, goes after it', async () => {
  const { sync, mark, undo, history, there } = useSimkl()
  await sync()
  await mark([EPISODES[0]])
  await sync(2)
  await mark([EPISODES[1]], '2026-11-20')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  await sync(3)
  expect(there()?.episodes?.map(([, number]) => number)).toEqual([2])
  expect(await history()).toEqual(EPISODES.slice(0, 2))
})

// Whose account it is

test('after her grant ends, the same account keeps what may be undone, and another one does not', async () => {
  const { site, sync, run, undo, summary, logins, there } = useSimkl()
  await sync()
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await sync()
  const { until } = (await summary()).undo!
  logins.records.clear()
  // Before its first read nobody knows whose it is, so nothing is undone.
  expect(await undo()).toEqual({ status: 'running' })
  expect(there(film)).toBeDefined()
  await sync(2)
  expect(there(film)).toBeUndefined()

  await run(personSeen({ person, film: FILMS[2]!, watched: '2026-10-02' }))
  await sync()
  expect((await summary()).undo).toMatchObject({ until, changes: 1 })
  // Another one has none of it, and has lost nothing. All of hers goes there,
  // what she undid on the first one too.
  logins.records.clear()
  site.switchTo(1).put({ ...seenOnSimkl, ids: { imdb: FILMS[5]! } })
  await sync(3)
  const next = await summary()
  expect(next.stopped).toBeNull()
  expect(next.undo).toMatchObject({ changes: 2 })
  expect(next.undo!.until).toBeGreaterThan(until)
  expect([there(film), there(FILMS[2])]).not.toContain(undefined)
  const films = [film, FILMS[2]!, FILMS[5]!]
  expect(Object.keys(await run(personSeenOf({ person, films })))).toHaveLength(
    3,
  )
})

test('an account nobody can name keeps no undo of the one before', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const { site, sync, run, summary, logins } = useSimkl()
  await sync()
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await sync()
  logins.records.clear()
  site.account = 'none' as never
  await sync()
  expect((await summary()).undo).toBeNull()
  expect(log.mock.calls.flat().join(' ')).not.toContain(film)
})

test('one service alone reads on while an undo cannot end', async () => {
  const down = { on: false }
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  const live = liveOf(kitsu)
  const { run, sync } = useSimkl({
    ...live,
    // It gives her list and takes nothing.
    write: (...args) => (down.on ? kitsu.refuses() : live.write(...args)),
  })
  await sync()
  await run(personSeen({ person, film, watched: '2026-10-02' }))
  await sync()
  down.on = true
  const undo = () => run(undoServiceSends({ person, service: 'kitsu' }))
  expect(await undo()).toEqual({ status: 'running' })
  kitsu.does(person, watched(FILMS[5]!))
  const read = () => run(syncService({ person, service: 'kitsu', asked: true }))
  expect(await read()).toEqual({ status: 'undoing' })
  await sync(2)
  // Three tries, and the rest goes on without it.
  expect(await read()).toMatchObject({ status: 'synced' })
  await sync()
  const seen = () => run(personSeenOf({ person, films: [film, FILMS[5]!] }))
  expect(Object.keys(await seen())).toHaveLength(2)
  // What she does meanwhile is no part of the undo, which ends in time.
  down.on = false
  await run(personSeen({ person, film: FILMS[6]!, watched: '2026-10-02' }))
  await sync()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 7 * 60 * 60_000)
  await sync(2)
  expect(
    besidesState(kitsu.list(person))
      .map((one) => String(one.title.ids.imdb))
      .toSorted(),
  ).toEqual([FILMS[5]!, FILMS[6]!].toSorted())
  expect(Object.keys(await seen())).toHaveLength(2)
})

const RATED = { rating: 8, ratedAt: '2026-10-02T21:00:00Z' }
const WANTED = { status: 'plantowatch', watchedAt: null } as const

test.each<[string, SimklItem, Partial<SimklItem>]>([
  ['a show, planned', { ...harbor, ...RATED }, { ...WANTED, episodes: [] }],
  [
    'a show, planned and with a score',
    { ...harbor, ...RATED },
    { ...WANTED, episodes: [], rating: 4 },
  ],
  [
    'a show, dropped',
    { ...harbor, ...RATED },
    { ...WANTED, status: 'dropped', episodes: [] },
  ],
  [
    'a planned show, with another score',
    { ...harbor, ...WANTED, ...RATED, episodes: [] },
    { ...WANTED, episodes: [], rating: 4 },
  ],
  ['a film, planned', { ...seenOnSimkl, ...RATED }, WANTED],
  [
    'a film, planned and with a score',
    { ...seenOnSimkl, ...RATED },
    { ...WANTED, rating: 4 },
  ],
  [
    'a film, dropped',
    { ...seenOnSimkl, ...RATED },
    { status: 'dropped', watchedAt: null },
  ],
])('an undo leaves what she made again on Simkl: %s', async (_, was, again) => {
  for (const synced of [true, false]) {
    const { kitsu, site, sync, undo } = useKitsu()
    const { rating: _rating, ratedAt: _ratedAt, ...bare } = was
    const imdb = was.ids!['imdb']!
    site.put(structuredClone(was))
    await sync(3)
    for (const { change, title } of kitsu.list(person))
      kitsu.does(person, {
        change:
          change === 'watched'
            ? 'unwatched'
            : change === 'rated'
              ? 'unrated'
              : 'unlisted',
        title,
      })
    await sync(3)
    expect(site.find({ imdb })).toBeUndefined()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 3_600_000)
    const at = new Date(Date.now() - 1000).toISOString()
    site.put({
      ...bare,
      addedAt: at,
      ...again,
      ...(again.rating && { ratedAt: at }),
    })
    const hers = structuredClone(site.find({ imdb }))
    if (synced) await sync()
    expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
    expect(site.find({ imdb })).toEqual(hers)
    await sync(3)
    expect(site.find({ imdb })).toEqual(hers)
    vi.useRealTimers()
  }
})

test('an undo that was cut short goes on with the score of a show it has begun', async () => {
  const { kitsu, site, sync, undo, there } = useKitsu()
  site.put({ ...harbor, ...RATED, status: 'hold' })
  await sync(3)
  for (const { change, title } of kitsu.list(person))
    kitsu.does(person, {
      change:
        change === 'watched'
          ? 'unwatched'
          : change === 'rated'
            ? 'unrated'
            : 'unlisted',
      title,
    })
  await sync(3)
  expect(there()).toBeUndefined()
  // Simkl lists it by itself as one she watches once the episodes are back.
  site.refuses.add('/sync/ratings')
  expect(await undo()).toEqual({ status: 'running' })
  expect(there()).toMatchObject({ status: 'watching' })
  expect(there()?.rating ?? null).toBeNull()
  site.refuses.clear()
  await sync()
  expect(there()?.rating).toBe(8)
})
