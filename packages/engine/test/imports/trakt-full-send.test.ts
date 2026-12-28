// The combined sync sends to Trakt too (#4196). A viewing sent twice is there twice, and taking a film out takes every play of
// it: `trakt-site.ts` behaves so, and here is what never happens to her history.
import { Effect } from 'effect'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
  markEpisodes,
  personRate,
  personSeen,
  recommendSession,
  recordFeedback,
  sendAllToTrakt,
  sendDueUnseen,
  setShowState,
  serviceSummary,
  answerServiceStop,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
  unseeFilm,
  watchlistAdd,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  RELEASED,
  traktConnectionOf,
  TraktSite,
} from '../sources/trakt-site.ts'
import { traktPage } from '../sources/trakt-paging.ts'
import { FILMS, liveOf, ok, person, watched } from './two-services.ts'

const HARBOR = 'tt9050701'
const FIRST = 'tt9050711'
const SECOND = 'tt9050712'
const FILM = FILMS[0]!
const OTHER = FILMS[1]!
const NOON = '2026-10-02T12:00:00.000Z'
const MINUTE = 60_000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const useTrakt = () => {
  const fixture = useFixture()
  const site = new TraktSite()
  for (const id of [FIRST, SECOND]) site.showOf.set(id, HARBOR)
  const { connection, running } = traktConnectionOf([person])
  const simkl = new FakeService({ id: 'simkl', oneEntry: false })
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: undefined },
    { trakt: connection, services: [liveOf(simkl)] },
  )
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(Effect.provideService(effect, Fetch, site.fetch)))
  return {
    fixture,
    site,
    simkl,
    running,
    run,
    later: (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE),
    sync: () => run(syncServices({ person, asked: true })),
    sees: (film: string, on: string | null = '2026-10-02') =>
      run(
        personSeen({ person, film, ...(on === null ? {} : { watched: on }) }),
      ),
    unsees: (film: string) => run(unseeFilm({ person, film, undoMs: 0 })),
    marks: (episodes: readonly string[]) =>
      run(
        markEpisodes({
          person,
          show: HARBOR,
          episodes: [...episodes],
          date: '2026-10-02',
        }),
      ),
    /** What she says of the show here; null takes it back. */
    sets: (state: 'paused' | 'left' | null) =>
      run(setShowState({ person, show: HARBOR, state })),
    states: async () => {
      const file = `show-states/${person}.json`
      return fixture.docs.exists(file)
        ? (JSON.parse(fixture.docs.read(file)) as unknown[])
        : []
    },
    undo: () => run(undoServiceSends({ person, service: 'trakt' })),
    summary: () => run(serviceSummary({ person, service: 'trakt' })),
  }
}

test('what she has here goes to Trakt once, and what is there never goes again', async () => {
  const { site, sync, sees, marks, run } = useTrakt()
  // Hers there, on another day than here, and under its own number.
  const own = site.watch('movies', OTHER, '2024-01-05T21:00:00.000Z')
  await sees(FILM)
  await sees(OTHER)
  await marks([FIRST, SECOND])
  await run(personRate({ person, ratings: [{ film: FILM, rating: 8 }] }))
  for (let i = 0; i < 3; i++) await sync()
  expect(site.of(FILM)).toMatchObject([{ at: NOON }])
  expect(site.of(OTHER)).toEqual([own])
  expect(site.of(FIRST)).toHaveLength(1)
  expect(site.of(SECOND)).toHaveLength(1)
  expect(site.ratings.get(FILM)).toBe(8)
  expect(site.posts('history')).toHaveLength(1)
})

test.each(['before', 'after', 'late'] as const)(
  'a send whose answer was lost (%s it got there) leaves one play',
  async (loses) => {
    const { site, sync, sees, later } = useTrakt()
    await sync()
    await sees(FILM)
    site.loses = loses
    await sync()
    // The network layer does not try it again by itself.
    expect(site.posts('history')).toHaveLength(1)
    // It may still get there: nobody sends another one meanwhile.
    later(2)
    await sync()
    expect(site.posts('history')).toHaveLength(1)
    later(2)
    site.land()
    later(3)
    await sync()
    // Nor does one go while Trakt may still answer with an older history.
    expect(site.posts('history')).toHaveLength(1)
    later(60)
    await sync()
    await sync()
    expect(site.of(FILM)).toHaveLength(1)
    expect(site.posts('history')).toHaveLength(loses === 'before' ? 2 : 1)
  },
)

test('a history that did not come whole says nothing of what is missing', async () => {
  const { site, sync, marks, sees } = useTrakt()
  await sync()
  site.watch('episodes', FIRST, '2026-10-02T21:00:00.000Z')
  await marks([FIRST])
  await sees(FILM)
  site.silent.add('history/episodes')
  await sync()
  expect(site.posts('history')).toEqual([])
  site.silent.clear()
  await sync()
  expect(site.of(FIRST)).toHaveLength(1)
  expect(site.of(FILM)).toHaveLength(1)
})

test('taking a film out takes only the viewing the Finder knew', async () => {
  const { site, sync, sees, unsees, run, later } = useTrakt()
  const third = FILMS[2]!
  for (const id of [FILM, OTHER, third]) await sees(id)
  await sync()
  await sync()
  // One she had seen long before, and only now says so there.
  site.watch('movies', third, '2020-01-05T21:00:00.000Z')
  site.plays.sort((a, b) => b.at.localeCompare(a.at))
  // She watched one of them there again.
  const again = site.watch('movies', OTHER, '2026-11-15T21:00:00.000Z')
  later(1)
  await unsees(FILM)
  await unsees(OTHER)
  await unsees(third)
  later(1)
  await run(sendDueUnseen)
  // Not by the old way, which takes every play of a film.
  expect(site.posts('history/remove')).toEqual([])
  await sync()
  await sync()
  expect(site.of(FILM)).toEqual([])
  expect(site.of(OTHER)).toHaveLength(2)
  expect(site.of(OTHER)).toContainEqual(again)
  expect(site.of(third)).toHaveLength(2)
  expect(site.posts('history/remove').every(({ body }) => body.ids)).toBe(true)
})

test('a viewing she put in place of the one she took out here stays', async () => {
  const { site, sync, marks, run, later } = useTrakt()
  await marks([FIRST])
  await sync()
  await sync()
  await run(unmarkEpisodes({ person, episodes: [FIRST] }))
  site.plays = []
  const hers = site.watch('episodes', FIRST, '2026-11-01T21:00:00.000Z')
  for (let i = 0; i < 3; i++) {
    later(20)
    await sync()
  }
  expect(site.of(FIRST)).toEqual([hers])
})

test('the older sends of /trakt add nothing beside the sync', async () => {
  const { site, sync, sees, marks, run } = useTrakt()
  await sees(FILM)
  await marks([FIRST])
  expect(site.sent).toEqual([])
  await sync()
  expect(await run(sendAllToTrakt({ person }))).toMatchObject({ history: 0 })
  await marks([SECOND])
  expect(await run(sendAllToTrakt({ person }))).toMatchObject({ history: 0 })
  await sync()
  await sync()
  for (const id of [FILM, FIRST, SECOND]) expect(site.of(id)).toHaveLength(1)
})

test('the film of a Sessão goes once, whatever the sync does meanwhile', async () => {
  const { site, sync, run } = useTrakt()
  const { session } = await run(
    recommendSession({ attendees: [person, 'bruno'] }),
  )
  await run(
    recordFeedback({
      session: session.id,
      film: FILM,
      ratings: [`${person}=8/10`],
    }),
  )
  expect(site.of(FILM)).toHaveLength(1)
  expect(site.ratings.get(FILM)).toBe(8)
  await sync()
  await run(sendAllToTrakt({ person }))
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
})

test('a Sessão adds no play of the night her account already has', async () => {
  const { site, run } = useTrakt()
  // In the evening here, the next day there.
  site.watch('movies', FILM, '2026-11-21T01:30:00.000Z')
  const { session } = await run(
    recommendSession({ attendees: [person, 'bruno'] }),
  )
  await run(recordFeedback({ session: session.id, film: FILM }))
  expect(site.of(FILM)).toHaveLength(1)
})

test('a send of its own waits for the sync that has the account', async () => {
  const { site, sync, sees, run, running } = useTrakt()
  await sees(FILM)
  let sent: ReturnType<typeof run> | undefined
  site.beforeWrite = async () => {
    expect(running.has(person)).toBe(true)
    sent = run(sendAllToTrakt({ person }))
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await sync()
  expect(await sent).toMatchObject({ history: 0 })
  expect(site.of(FILM)).toHaveLength(1)
})

test('an undo takes out only the plays the Finder wrote', async () => {
  const { site, sync, sees, undo, later } = useTrakt()
  const [undated, dated, replaced, twice, hers] = FILMS as [
    string,
    string,
    string,
    string,
    string,
  ]
  const own = site.watch('movies', hers, '2024-01-05T21:00:00.000Z')
  await sees(undated, null)
  for (const film of [dated, replaced, twice, hers]) await sees(film)
  await sync()
  expect(site.of(undated)).toMatchObject([{ at: RELEASED }])
  later(60)
  // She changed two of them there since.
  site.plays = site.plays.filter(({ imdb }) => imdb !== replaced)
  const other = site.watch('movies', replaced, '2025-03-01T21:00:00.000Z')
  const again = site.watch('movies', twice, '2026-11-20T10:30:00.000Z')
  expect(await undo()).toMatchObject({ status: 'undone', left: 2 })
  expect(site.of(undated)).toEqual([])
  expect(site.of(dated)).toEqual([])
  expect(site.of(replaced)).toEqual([other])
  expect(site.of(twice)).toHaveLength(2)
  expect(site.of(twice)).toContainEqual(again)
  expect(site.of(hers)).toEqual([own])
  expect(site.posts('history/remove').every(({ body }) => body.ids)).toBe(true)
  // And none of it goes there again.
  await sync()
  expect(site.of(undated)).toEqual([])
})

test('a play with no day that she put there herself is not undone', async () => {
  const { site, sync, sees, undo, later } = useTrakt()
  await sees(FILM, null)
  await sync()
  later(60)
  // Hers, of the day the film came out, as Trakt offers.
  site.plays = []
  const own = site.watch('movies', FILM, RELEASED)
  expect(await undo()).toMatchObject({ status: 'undone', undone: 0, left: 1 })
  expect(site.of(FILM)).toEqual([own])
})

test.each(['before', 'after', 'late'] as const)(
  'an undo puts her play back once, though an answer is lost (%s)',
  async (loses) => {
    const { site, sync, unsees, sees, undo, later, summary } = useTrakt()
    const at = '2026-09-02T21:00:00.000Z'
    site.watch('movies', FILM, at)
    await sees(FILM)
    await sync()
    await sync()
    await unsees(FILM)
    await sync()
    expect(site.of(FILM)).toEqual([])
    site.loses = loses
    expect(await undo()).toEqual({ status: 'running' })
    await sync()
    expect(site.posts('history')).toHaveLength(1)
    later(3)
    site.land()
    later(60)
    await sync()
    expect((await summary()).undo).toBeNull()
    expect(site.of(FILM)).toMatchObject([{ at }])
    expect(site.posts('history')).toHaveLength(loses === 'before' ? 2 : 1)
  },
)

test('too much gone from Trakt at once stops it, and nothing leaves her other services', async () => {
  const { site, simkl, sync, summary, run, later } = useTrakt()
  const films = FILMS.slice(0, 12)
  simkl.connect(
    person,
    films.map((id) => watched(id, NOON)),
  )
  await sync()
  await sync()
  expect(site.plays).toHaveLength(12)
  const had = site.plays
  site.plays = []
  await sync()
  const { stopped } = await summary()
  expect(stopped).toMatchObject({ titles: 12, of: 12 })
  expect(simkl.list(person)).toHaveLength(12)
  await run(
    answerServiceStop({
      person,
      service: 'trakt',
      stop: stopped!.id,
      answer: 'keep',
    }),
  )
  later(60)
  await sync()
  await sync()
  expect(site.plays).toHaveLength(had.length)
  expect(new Set(site.plays.map(({ imdb }) => imdb)).size).toBe(12)
})

test('a title on her watchlist here stays when Trakt takes it off for being watched', async () => {
  const { fixture, site, sync, sees, run } = useTrakt()
  await sync()
  await sees(FILM)
  await run(watchlistAdd({ person, film: FILM }))
  await sync()
  // As Trakt does with one watched since.
  site.watchlist.delete(FILM)
  await sync()
  await sync()
  expect(fixture.docs.read(`people/${person}.md`)).toMatch(
    new RegExp(`watchlist:[^]*${FILM}`),
  )
  expect(site.posts('watchlist/remove')).toEqual([])
})

test('a full watchlist on a free account holds nothing else back', async () => {
  const { site, sync, sees, run } = useTrakt()
  site.watchlistFull = true
  await sees(FILM)
  await run(watchlistAdd({ person, film: OTHER }))
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  expect(site.watchlist.size).toBe(0)
})

// Trakt gives at most 250 items a page (#4779).

/** `size` plays she has there of films the Finder does not have, a day apart
 * up to the start of November. */
const others = (site: TraktSite, size: number) => {
  for (let i = size; i > 0; i--)
    site.watch(
      'movies',
      `tt8${String(i).padStart(6, '0')}`,
      new Date(
        Date.parse('2026-11-01T20:00:00Z') - i * 3_600_000,
      ).toISOString(),
    )
}

test('films of an older page get no second play, by the sync or by "Enviar tudo"', async () => {
  const { site, sync, sees, run } = useTrakt()
  const old = FILMS.slice(0, 5)
  for (const id of old) site.watch('movies', id, '2024-01-05T21:00:00.000Z')
  others(site, 300)
  for (const id of old) await sees(id)
  expect(await run(sendAllToTrakt({ person }))).toMatchObject({ history: 0 })
  await sync()
  await sync()
  expect(await run(sendAllToTrakt({ person }))).toMatchObject({ history: 0 })
  expect(site.posts('history')).toEqual([])
  for (const id of old) expect(site.of(id)).toHaveLength(1)
})

test('what the Finder sent stays as newer plays push it to another page', async () => {
  const { site, fixture, sync, sees, later } = useTrakt()
  others(site, 245)
  const own = FILMS.slice(0, 5)
  for (const id of own) await sees(id)
  await sync()
  await sync()
  for (const id of own) expect(site.of(id)).toHaveLength(1)
  later(60)
  for (const id of FILMS.slice(5, 8))
    site.watch('movies', id, '2026-11-20T11:00:00.000Z')
  await sync()
  later(60)
  await sync()
  const file = fixture.docs.read(`people/${person}.md`)
  for (const id of own) {
    expect(site.of(id)).toHaveLength(1)
    expect(file).toContain(id)
  }
  expect(site.plays).toHaveLength(253)
  expect(site.posts('history/remove')).toEqual([])
})

test('a watchlist of several pages loses nothing, here or there', async () => {
  const { site, fixture, sync, run, later } = useTrakt()
  const add = (imdb: string) => site.watchlist.set(imdb, 'movies')
  for (let i = 0; i < 260; i++) add(`tt8${String(i).padStart(6, '0')}`)
  const there = FILMS.slice(0, 5)
  for (const id of there) add(id)
  await sync()
  const here = FILMS.slice(5, 8)
  for (const film of here) await run(watchlistAdd({ person, film }))
  for (let i = 0; i < 3; i++) {
    await sync()
    later(40)
  }
  expect(site.watchlist.size).toBe(268)
  const file = fixture.docs.read(`people/${person}.md`)
  for (const id of here) expect(file).toContain(id)
  expect(site.posts('watchlist/remove')).toEqual([])
  const { titles } = await run(serviceSummary({ person, service: 'trakt' }))
  expect(titles).toBeGreaterThanOrEqual(5)
})

test('an undo finds its plays behind more than a page of hers', async () => {
  const { site, sync, sees, undo, later } = useTrakt()
  const own = FILMS.slice(0, 3)
  for (const id of own) await sees(id)
  await sync()
  others(site, 300)
  later(60)
  expect(await undo()).toEqual({ status: 'undone', undone: 3, left: 0 })
  for (const id of own) expect(site.of(id)).toEqual([])
  expect(site.plays).toHaveLength(300)
})

// Answers of Trakt that are not the truth.

type Site = ReturnType<typeof useTrakt>['site']
const HISTORY = 'history/movies'
test.each<[string, Site['answers']]>([
  [
    'a page is short',
    (list, page, url, items) =>
      list === HISTORY && page === 1
        ? traktPage(url, items.slice(0, 200), { count: items.length })
        : undefined,
  ],
  [
    'a later page fails',
    (list, page) =>
      list === HISTORY && page === 2
        ? new Response(null, { status: 404 })
        : undefined,
  ],
  [
    'the history comes empty, with no count',
    (list) => (list === HISTORY ? Response.json([]) : undefined),
  ],
  [
    'the history is something else',
    (list) => (list === HISTORY ? Response.json({}) : undefined),
  ],
  ['the account is refused', () => new Response(null, { status: 403 })],
  [
    'the dropped shows are refused',
    (list) =>
      list === 'hidden/dropped'
        ? new Response(null, { status: 403 })
        : undefined,
  ],
])(
  'when %s, the sync and the undo leave everything alone',
  async (_, answers) => {
    const { site, fixture, sync, sees, unsees, undo, later } = useTrakt()
    others(site, 300)
    await sees(FILM)
    await sync()
    await sync()
    later(60)
    const before = site.sent.length
    site.answers = answers
    await sees(OTHER)
    await unsees(FILM)
    await sync()
    await sync()
    expect(await undo()).toEqual({ status: 'running' })
    expect(site.sent.slice(before)).toEqual([])
    expect(site.plays).toHaveLength(301)
    expect(fixture.docs.read(`people/${person}.md`)).toContain(OTHER)
  },
)

test('a Sessão sends no film while the history is not whole', async () => {
  const { site, run } = useTrakt()
  site.watch('movies', FILM, '2026-11-20T21:30:00.000Z')
  others(site, 300)
  site.answers = (list, page, url, items) =>
    list === HISTORY && page === 1
      ? traktPage(url, items.slice(0, 200), { count: items.length })
      : undefined
  const { session } = await run(
    recommendSession({ attendees: [person, 'bruno'] }),
  )
  const { warnings } = await run(
    recordFeedback({ session: session.id, film: FILM }),
  )
  expect(warnings).toEqual([expect.stringContaining('envio ao Trakt falhou')])
  expect(site.of(FILM)).toHaveLength(1)
})

test('what she does in the Finder while the pages come is kept, and goes too', async () => {
  const { site, fixture, sync, sees, marks, run } = useTrakt()
  others(site, 600)
  let once = true
  site.beforeRead = async (list, page) => {
    if (list !== HISTORY || page !== 2 || !once) return
    once = false
    await sees(FILM)
    await marks([FIRST])
    await run(watchlistAdd({ person, film: OTHER }))
  }
  await sync()
  site.beforeRead = null
  await sync()
  const file = fixture.docs.read(`people/${person}.md`)
  for (const id of [FILM, OTHER]) expect(file).toContain(id)
  for (const id of [FILM, FIRST]) expect(site.of(id)).toHaveLength(1)
  expect(site.watchlist.has(OTHER)).toBe(true)
})

test('a history send that gets a 502 is not tried again by itself', async () => {
  const { site, sync, sees } = useTrakt()
  await sees(FILM)
  site.refuses = 502
  await sync()
  await sync()
  expect(site.posts('history')).toHaveLength(1)
})

test('a Trakt that still answers as before a write loses and doubles nothing', async () => {
  const { site, fixture, sync, sees, marks, run, undo, later } = useTrakt()
  await run(personRate({ person, ratings: [{ film: OTHER, rating: 6 }] }))
  await sync()
  await sees(FILM)
  await marks([FIRST])
  await run(personRate({ person, ratings: [{ film: FILM, rating: 8 }] }))
  await run(watchlistAdd({ person, film: FILMS[2]! }))
  const sent = site.posts('history').length
  site.caches()
  await sync()
  const kept = () => fixture.docs.read(`people/${person}.md`)
  const mine = kept()
  for (let i = 0; i < 3; i++) {
    later(10)
    await sync()
    await run(sendAllToTrakt({ person }))
  }
  // Not undone yet: whether it got there cannot be told.
  expect(await undo()).toEqual({ status: 'running' })
  expect(kept()).toBe(mine)
  for (const id of [FILM, FIRST]) expect(site.of(id)).toHaveLength(1)
  expect(site.posts('history')).toHaveLength(sent + 1)
  site.clears()
  later(60)
  await sync()
  // The undo she asked for goes on by itself.
  expect(site.of(FILM)).toEqual([])
  expect(kept()).toBe(mine)
})

test('a play with no date to tell it by is not taken out', async () => {
  const { site, sync, sees, unsees } = useTrakt()
  await sees(FILM, null)
  await sync()
  // Hers, in the place of the Finder's, before it was ever read.
  site.plays = []
  const own = site.watch('movies', FILM, '2020-02-02T20:00:00.000Z')
  await unsees(FILM)
  await sync()
  await sync()
  expect(site.of(FILM)).toEqual([own])
})

// Larguei is Trakt's list of dropped shows.

test('Larguei goes to Trakt and comes from it, and Pausado stays here', async () => {
  const { site, sync, sets, states } = useTrakt()
  await sets('left')
  await sync()
  expect([...site.dropped.keys()]).toEqual([HARBOR])
  await sync()
  expect(site.posts('hidden/dropped')).toHaveLength(1)
  // She takes it back on Trakt.
  site.dropped.clear()
  vi.setSystemTime(Date.now() + 60 * MINUTE)
  await sync()
  expect(await states()).toEqual([])
  site.dropped.set(HARBOR, new Date().toISOString())
  await sync()
  expect(await states()).toMatchObject([{ show: HARBOR, state: 'left' }])
  const sent = site.sent.length
  vi.setSystemTime(Date.now() + 60 * MINUTE)
  await sets('paused')
  await sync()
  await sync()
  expect(site.sent).toHaveLength(sent)
  expect(await states()).toMatchObject([{ state: 'paused' }])
})

test('Larguei takes nothing off her watchlist there, and taking it back brings it out', async () => {
  const { site, sync, sets, states, later } = useTrakt()
  site.watchlist.set(HARBOR, 'shows')
  await sync()
  await sets('left')
  await sync()
  await sync()
  expect(site.dropped.has(HARBOR)).toBe(true)
  expect(site.watchlist.has(HARBOR)).toBe(true)
  later(60)
  await sync()
  expect(await states()).toMatchObject([{ state: 'left' }])
  await sets(null)
  await sync()
  expect(site.dropped.size).toBe(0)
  later(60)
  await sync()
  await sync()
  expect(site.watchlist.has(HARBOR)).toBe(true)
  expect(site.posts('watchlist/remove')).toEqual([])
  expect(await states()).toEqual([])
})

test('a show she takes back there, still on her watchlist, is not dropped again', async () => {
  const { site, sync, states, later } = useTrakt()
  site.watchlist.set(HARBOR, 'shows')
  site.dropped.set(HARBOR, '2026-03-02T12:00:00.000Z')
  await sync()
  expect(await states()).toMatchObject([{ show: HARBOR, state: 'left' }])
  later(60)
  site.dropped.clear()
  await sync()
  await sync()
  expect(await states()).toEqual([])
  expect(site.sent).toEqual([])
})

test('Quero ver in the place of Larguei takes it off the dropped shows', async () => {
  const { site, sync, sets, run, later } = useTrakt()
  await sets('left')
  await sync()
  later(60)
  await sets(null)
  await run(watchlistAdd({ person, film: HARBOR }))
  await sync()
  await sync()
  expect(site.dropped.size).toBe(0)
  expect(site.watchlist.has(HARBOR)).toBe(true)
})

test('an undo takes out the Larguei of the Finder, and puts hers back with its day', async () => {
  const { site, sync, sets, undo, later } = useTrakt()
  await sync()
  await sets('left')
  await sync()
  later(1)
  expect(await undo()).toEqual({ status: 'undone', undone: 1, left: 0 })
  expect(site.dropped.size).toBe(0)

  const other = useTrakt()
  const day = '2026-03-02T12:00:00.000Z'
  other.site.dropped.set(HARBOR, day)
  await other.sync()
  await other.sets(null)
  await other.run(watchlistAdd({ person, film: HARBOR }))
  await other.sync()
  expect(other.site.dropped.size).toBe(0)
  other.later(1)
  expect(await other.undo()).toMatchObject({ status: 'undone', left: 0 })
  expect([...other.site.dropped]).toEqual([[HARBOR, day]])
  expect(other.site.watchlist.size).toBe(0)
})

test('many shows out of the dropped ones at once stop the sync', async () => {
  const { site, sync, summary } = useTrakt()
  for (let i = 0; i < 12; i++)
    site.dropped.set(`tt8${String(i).padStart(6, '0')}`, NOON)
  await sync()
  site.dropped.clear()
  await sync()
  expect((await summary()).stopped).toMatchObject({ titles: 12 })
})
