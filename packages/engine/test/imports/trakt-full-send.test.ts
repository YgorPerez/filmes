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
    later(4)
    await sync()
    expect((await summary()).undo).toBeNull()
    expect(site.of(FILM)).toMatchObject([{ at }])
    expect(site.posts('history')).toHaveLength(loses === 'before' ? 2 : 1)
  },
)

test('too much gone from Trakt at once stops it, and nothing leaves her other services', async () => {
  const { site, simkl, sync, summary, run } = useTrakt()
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
