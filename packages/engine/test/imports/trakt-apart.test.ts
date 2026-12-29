// What one answer of Trakt says is of that request and of that list alone (#4196): a send is several requests, and a read
// several lists, and one that is refused or cut says nothing of the others. Trakt may also answer for an hour as before a
// write (trakt/trakt-api#733).
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { personRate, watchlistAdd } from '../../src/index.ts'
import { traktPage } from '../sources/trakt-paging.ts'
import type { TraktSite } from '../sources/trakt-site.ts'
import { skipsPauses } from './no-pauses.ts'
import {
  FILM,
  FIRST,
  HARBOR,
  MINUTE,
  NOON,
  OTHER,
  SECOND,
  useTrakt,
} from './trakt-scene.ts'
import { FILMS, person, rated, watched } from './two-services.ts'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  skipsPauses()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// A send in several requests

const FEW = FILMS.slice(0, 8)

test.each([
  ['ratings', 429],
  ['ratings', 422],
  ['ratings', 503],
  ['watchlist', 429],
])(
  'plays that Trakt took are not sent again when %s answers %i',
  async (refused, status) => {
    const { site, sync, sees, run, undo, later, summary } = useTrakt()
    for (const id of FEW) await sees(id)
    await run(
      personRate({
        person,
        ratings: FEW.slice(0, 5).map((id) => ({ film: id, rating: 8 })),
      }),
    )
    await run(watchlistAdd({ person, film: FILMS[8]! }))
    site.refuses = (path) => (path === refused ? status : null)
    site.caches()
    await sync()
    expect(site.plays).toHaveLength(FEW.length)
    site.refuses = null
    for (let i = 0; i < 3; i++) {
      later(16)
      await sync()
    }
    expect(site.plays).toHaveLength(FEW.length)
    site.clears()
    later(60)
    await sync()
    expect(site.plays).toHaveLength(FEW.length)
    expect(site.ratings.size).toBe(5)
    later(61)
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.plays).toEqual([])
    expect((await summary()).undo).toBeNull()
  },
)

test.each([420, 429, 422])(
  'Larguei there that becomes Quero ver is not lost when the watchlist answers %i',
  async (status) => {
    const { fixture, site, simkl, sync, sets, states, run, later } = useTrakt()
    simkl.connect(person)
    await sets('left')
    await sync()
    expect(site.dropped.has(HARBOR)).toBe(true)
    later(61)
    await sync()
    await sets(null)
    await run(watchlistAdd({ person, film: HARBOR }))
    const mine = () => fixture.docs.read(`people/${person}.md`)
    site.refuses = (path) => (path === 'watchlist' ? status : null)
    for (let i = 0; i < 4; i++) {
      await sync()
      later(61)
    }
    expect(await states()).toEqual([])
    expect(mine()).toContain(HARBOR)
    expect(simkl.list(person)).toMatchObject([{ state: 'planned' }])
    site.refuses = null
    later(6 * 60)
    await sync()
    expect([site.watchlist.has(HARBOR), site.dropped.size]).toEqual([true, 0])
    expect(mine()).toContain(HARBOR)
  },
)

/** Enough films for two requests of the history. */
const many = Array.from(
  { length: 104 },
  (_, i) => `tt7${String(i).padStart(6, '0')}`,
)
const useMany = () => {
  const all = useTrakt()
  using db = new DatabaseSync(all.fixture.database)
  const insert = db.prepare(
    "INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, 'Um', 2001, 900, 'film')",
  )
  for (const id of many) insert.run(id)
  all.simkl.connect(
    person,
    many.map((id) => watched(id)),
  )
  return all
}

test('of two requests of the history, only the refused one goes again', async () => {
  const { site, sync, later } = useMany()
  let posts = 0
  site.refuses = (path) => (path === 'history' && ++posts === 2 ? 429 : null)
  site.caches()
  await sync()
  expect(site.plays).toHaveLength(100)
  later(16)
  await sync()
  later(16)
  await sync()
  expect(site.plays).toHaveLength(many.length)
  expect(new Set(site.plays.map(({ imdb }) => imdb)).size).toBe(many.length)
})

test('an undo puts a play back once when its next request is refused', async () => {
  const { site, sync, sees, unsees, run, undo, later, summary } = useTrakt()
  site.watch('movies', FILM, '2026-09-02T21:00:00.000Z')
  site.ratings.set(FILM, 9)
  await sees(FILM)
  await run(personRate({ person, ratings: [{ film: FILM, rating: 9 }] }))
  await sync()
  await sync()
  await unsees(FILM)
  await sync()
  expect([site.of(FILM), site.ratings.size]).toEqual([[], 0])
  later(61)
  site.refuses = (path) => (path === 'ratings' ? 429 : null)
  site.caches()
  expect(await undo()).toEqual({ status: 'running' })
  site.refuses = null
  for (let i = 0; i < 3; i++) {
    later(16)
    await sync()
  }
  expect(site.of(FILM)).toHaveLength(1)
  site.clears()
  later(61)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  expect(site.ratings.get(FILM)).toBe(9)
  expect((await summary()).undo).toBeNull()
})

test('a grant that ended before the history went blocks nothing', async () => {
  const { site, sync, sees, connection, later } = useTrakt()
  await sync()
  await sees(FILM)
  const { accessToken } = connection
  let asked = 0
  // The read has a token, and the send no more.
  Object.assign(connection, {
    accessToken: (...args: Parameters<typeof accessToken>) =>
      ++asked > 1 ? Promise.resolve(null) : accessToken(...args),
  })
  await sync()
  expect(site.plays).toEqual([])
  Object.assign(connection, { accessToken })
  later(16)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
})

// The record of what went

test('disconnecting takes the titles that went off the record, and still sends none twice', async () => {
  const { site, fixture, sync, sees, leaves, later } = useTrakt()
  await sees(FILM)
  site.caches()
  await sync()
  await leaves()
  const kept = fixture.docs
    .list(`connected-services/${person}`)
    .filter((path) => path.includes('trakt-'))
  expect(kept.join()).not.toContain('plays')
  for (const path of kept) expect(fixture.docs.read(path)).not.toContain(FILM)
  // The same account again, which still answers as before.
  later(16)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  site.clears()
  later(61)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
})

// A read in several lists

const LISTS = [
  'history/movies',
  'history/episodes',
  'ratings/movies',
  'ratings/shows',
  'ratings/episodes',
  'watchlist/movies',
  'watchlist/shows',
  'hidden/dropped',
]
const FAILS: Record<string, TraktSite['answers']> = {
  missing: () => new Response(null, { status: 418 }),
  refused: () => new Response(null, { status: 403 }),
  empty: () => Response.json([]),
  cut: (_list, _page, url, items) =>
    traktPage(url, items.slice(1), { count: items.length }),
}
const NORTH = 'tt9050703'
const QUIET = 'tt9050702'

/** Something in every list, and one show in both of the shows'. */
const full = async (
  all: ReturnType<typeof useTrakt>,
  dropped: 'older' | 'newer',
) => {
  const { site, simkl, sync } = all
  site.watch('movies', FILM, '2026-09-02T21:00:00.000Z')
  site.watch('episodes', FIRST, '2026-09-03T21:00:00.000Z')
  site.watch('episodes', SECOND, '2026-09-04T21:00:00.000Z')
  site.ratings.set(FILM, 9)
  site.ratings.set(`shows ${HARBOR}`, 8)
  site.ratings.set(`episodes ${FIRST}`, 7)
  site.watchlist.set(OTHER, 'movies')
  for (const [show, day] of [
    [QUIET, '2026-05-01T12:00:00.000Z'],
    [NORTH, '2026-05-02T12:00:00.000Z'],
  ] as const) {
    site.watchlist.set(show, 'shows')
    site.listedAt.set(show, day)
  }
  site.dropped.set(
    NORTH,
    dropped === 'newer'
      ? '2026-06-01T12:00:00.000Z'
      : '2026-04-01T12:00:00.000Z',
  )
  simkl.connect(person, [rated(FILMS[4]!, 6)])
  for (let i = 0; i < 3; i++) await sync()
  all.later(61)
  await sync()
  const has = async () => ({
    simkl: simkl
      .list(person)
      .map((one) => JSON.stringify(one))
      .toSorted(),
    states: await all.states(),
    file: all.fixture.docs.read(`people/${person}.md`),
    episodes: all.fixture.docs.read(`episodes/${person}.md`),
  })
  return { ...all, has }
}

test.each(
  LISTS.flatMap((list) =>
    Object.keys(FAILS).flatMap((how) =>
      (['newer', 'older'] as const).map(
        (dropped) => [list, how, dropped] as const,
      ),
    ),
  ),
)(
  'with %s %s, nothing is concluded from the others (dropped entry %s)',
  async (list, how, dropped) => {
    const { site, sync, later, has } = await full(useTrakt(), dropped)
    const before = await has()
    const sent = site.sent.length
    site.answers = (asked, ...rest) =>
      asked === list ? FAILS[how]!(asked, ...rest) : undefined
    for (let i = 0; i < 2; i++) {
      later(20)
      await sync()
    }
    expect(await has()).toEqual(before)
    site.answers = () => undefined
    later(6 * 60)
    await sync()
    expect(await has()).toEqual(before)
    expect(site.sent).toHaveLength(sent)
  },
)

test.each(
  ['missing', 'refused', 'cut'].flatMap((how) => [
    ['ratings/shows', how, 'ratings'],
    ['watchlist/shows', how, 'hidden/dropped'],
    ['hidden/dropped', how, 'watchlist'],
  ]),
)(
  'what she may have there in %s, %s from the first read on, is not written over',
  async (list, how, path) => {
    const { site, sync, run, sets, later } = useTrakt()
    await run(personRate({ person, ratings: [{ film: HARBOR, rating: 6 }] }))
    if (path === 'watchlist') {
      await run(watchlistAdd({ person, film: HARBOR }))
      site.dropped.set(HARBOR, NOON)
    } else {
      await sets('left')
      site.watchlist.set(HARBOR, 'shows')
    }
    site.ratings.set(`shows ${HARBOR}`, 9)
    site.answers = (asked, ...rest) =>
      asked === list ? FAILS[how]!(asked, ...rest) : undefined
    for (let i = 0; i < 2; i++) {
      await sync()
      later(20)
    }
    expect(site.sent.filter((one) => one.path === path)).toEqual([])
  },
)

test.each(['missing', 'refused', 'cut'])(
  'Larguei here stays, on Simkl too, with the dropped shows %s',
  async (how) => {
    const { site, simkl, sync, sets, states, later } = useTrakt()
    site.watchlist.set(HARBOR, 'shows')
    simkl.connect(person)
    await sync()
    await sets('left')
    await sync()
    later(61)
    site.answers = (asked, ...rest) =>
      asked === 'hidden/dropped' ? FAILS[how]!(asked, ...rest) : undefined
    await sync()
    await sync()
    expect(await states()).toMatchObject([{ show: HARBOR, state: 'left' }])
    expect(simkl.list(person)).toMatchObject([
      { change: 'state', state: 'left' },
    ])
  },
)

// What Trakt has no place for

test.each(['dropped', 'watchlist'] as const)(
  'a show paused here stays so when it leaves the %s of Trakt',
  async (list) => {
    const { site, simkl, sync, sets, states, later } = useTrakt()
    if (list === 'dropped') site.dropped.set(HARBOR, '2026-06-01T12:00:00.000Z')
    else site.watchlist.set(HARBOR, 'shows')
    simkl.connect(person)
    await sync()
    await sets('paused')
    await sync()
    later(61)
    // By her hand, or by Trakt as an episode of before the pause gets there:
    // one she watches after it ends the pause here (#4190).
    if (list === 'dropped') site.dropped.clear()
    else site.watch('episodes', FIRST, NOON)
    for (let i = 0; i < 3; i++) {
      await sync()
      later(20)
    }
    expect(await states()).toMatchObject([{ show: HARBOR, state: 'paused' }])
    // What she says there of it is still news.
    site.dropped.set(HARBOR, new Date(Date.now() + MINUTE).toISOString())
    later(2)
    await sync()
    expect(await states()).toMatchObject([{ state: 'left' }])
  },
)

test('Trakt answers without the watch after its hour: it stays here and on Simkl', async () => {
  const { site, simkl, sync, here, later } = useTrakt()
  simkl.connect(person, [watched(FILM)])
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  site.plays = []
  for (let i = 0; i < 4; i++) {
    later(61)
    await sync()
  }
  expect(here().has(FILM)).toBe(true)
  expect(simkl.list(person)).toContainEqual(watched(FILM))
  expect(site.posts('history')).toHaveLength(1)
})

test('and a watch that Trakt had shown inside that hour leaves by her hand', async () => {
  const { site, simkl, sync, here, later } = useTrakt()
  simkl.connect(person, [watched(FILM)])
  await sync()
  later(5)
  await sync()
  site.plays = []
  for (let i = 0; i < 2; i++) {
    later(61)
    await sync()
  }
  expect(here().has(FILM)).toBe(false)
  expect(simkl.list(person)).not.toContainEqual(watched(FILM))
})
