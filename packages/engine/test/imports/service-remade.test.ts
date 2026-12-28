// A title that the Finder took out of Simkl, and the undo of that (#4952): one she has made again there by then is hers, whole,
// and one the undo has begun to put back is finished, wherever it was cut.
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  makeEngine,
  type ServiceConnection,
  markEpisodes,
  personRate,
  serviceSummary,
  simklService,
  syncServices,
  undoServiceSends,
} from '../../src/index.ts'
import { useAnime as animeScene } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  SimklLogins,
  SimklSite,
  type SimklItem,
} from '../sources/simkl-site.ts'
import { diesAt } from './anilist-many.ts'
import { cutsAt, emptied, untilCut } from './cuts.ts'
import { FILMS, liveOf, ok, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const HARBOR = 'tt9050701'
const EPISODES = ['tt9050711', 'tt9050712', 'tt9050713']
const OLD = '2026-10-02T21:00:00Z'
const DAYS: [number, number, string][] = [
  [1, 1, '2026-10-01T21:00:00Z'],
  [1, 2, OLD],
]
const show: SimklItem = {
  kind: 'shows',
  simkl: 501,
  ids: { imdb: HARBOR },
  title: 'Quiet Harbor',
  year: 2019,
  status: 'watching',
  watchedAt: OLD,
  rating: 8,
  ratedAt: OLD,
  episodes: DAYS,
}
const film: SimklItem = {
  kind: 'movies',
  simkl: 77,
  ids: { imdb: FILMS[0]! },
  title: 'Seen',
  status: 'completed',
  watchedAt: OLD,
  rating: 8,
  ratedAt: OLD,
}

const later = (ms = 3_600_000) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + ms)
}

/** All of hers on Simkl, and taken out there by the Finder an hour ago. */
const outOfSimkl = async (...all: SimklItem[]) => {
  const anime = animeScene()
  for (const { kind, ids } of all)
    if (ids!['imdb']!.startsWith('tt88'))
      anime.add(ids!['imdb']!, kind === 'shows' ? [3] : undefined)
  const site = new SimklSite().install()
  site.applies = true
  const logins = new SimklLogins(site, person)
  // The very one of the logins, so that a death reaches it.
  const connection = Object.assign(logins.connection, {
    writeToken: (...args: Parameters<ServiceConnection['accessToken']>) =>
      logins.connection.accessToken(...args),
  })
  const kitsu = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  const start = () =>
    makeEngine(anime.fixture.vars, {
      services: [simklService(connection, 0), liveOf(kitsu)],
    })
  let engine = start()
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(effect))
  const sync = async (times = 1) => {
    for (let i = 0; i < times; i++)
      await run(syncServices({ person, asked: true }))
  }
  const now = () =>
    all.map(({ simkl, ids }) => structuredClone(site.find({ simkl, ...ids })))
  site.put(...structuredClone(all))
  await sync(3)
  await emptied(kitsu, sync, async () => {
    const { stopped } = await run(serviceSummary({ person, service: 'kitsu' }))
    if (stopped)
      await run(
        answerServiceStop({
          person,
          service: 'kitsu',
          stop: stopped.id,
          answer: 'confirm',
        }),
      )
  })
  expect(now().filter((one) => one !== undefined)).toEqual([])
  later()
  site.runUntil(Date.now())
  return {
    site,
    logins,
    run,
    sync,
    now,
    there: () => now()[0],
    restart: async () => {
      const old = engine
      engine = start()
      await old.dispose()
    },
    undo: () => run(undoServiceSends({ person, service: 'simkl' })),
    /** She makes them again: only what is given is there. */
    remakes: (...again: Partial<SimklItem>[]) => {
      const at = new Date(Date.now() - 1000).toISOString()
      for (const [n, is] of again.entries()) {
        const { rating: _rating, ratedAt: _ratedAt, ...bare } = all[n]!
        site.put({
          ...bare,
          addedAt: at,
          watchedAt: null,
          ...(bare.episodes && { episodes: [] }),
          ...is,
          ...(is.rating && { ratedAt: at }),
        })
      }
    },
  }
}

const SHOWS = [
  ['plantowatch', [0]],
  ['watching', [0, 1, 2]],
  ['hold', [0, 1, 2]],
  ['dropped', [0, 1, 2]],
  ['completed', [2]],
] as const
const MOVIES = [
  ['plantowatch', [0]],
  ['dropped', [0]],
  ['completed', [1]],
] as const

test.each([
  ['show', show, SHOWS, false],
  ['show', show, SHOWS, true],
  ['film', film, MOVIES, false],
  ['film', film, MOVIES, true],
] as const)(
  'an undo leaves every %s that she made again, whatever it is by now',
  async (_, was, states, synced) => {
    later(0)
    const at = new Date(Date.now() + 3_599_000).toISOString()
    const again = states.flatMap(([status, all]) =>
      all.flatMap((seen) =>
        [undefined, 8, 4].map((rating): Partial<SimklItem> => ({
          status,
          ...(rating && { rating }),
          ...(seen > 0 && { watchedAt: at }),
          ...(was.episodes && {
            episodes: DAYS.slice(0, seen).map(([s, n]) => [s, n, at]),
          }),
        })),
      ),
    )
    const { sync, now, undo, remakes } = await outOfSimkl(
      ...again.map((_, n) => ({
        ...was,
        simkl: 9000 + n,
        ids: { imdb: `tt88${String(n).padStart(5, '0')}` },
      })),
    )
    remakes(...again)
    const hers = now()
    if (synced) await sync()
    expect(await undo()).toMatchObject({ status: 'undone', undone: 0 })
    expect(now()).toEqual(hers)
    await sync(3)
    expect(now()).toEqual(hers)
  },
)

test.each(['rates', 'marks an episode'])(
  'once she made it again and %s here, the undo takes back only that',
  async (what) => {
    const { site, sync, there, undo, run, remakes } = await outOfSimkl(show)
    remakes({ status: 'plantowatch' })
    await sync(2)
    later()
    if (what === 'rates')
      await run(personRate({ person, ratings: [{ film: HARBOR, rating: 5 }] }))
    else
      await run(
        markEpisodes({
          person,
          show: HARBOR,
          episodes: [EPISODES[0]!],
          date: '2026-11-19',
        }),
      )
    await sync(2)
    const sent = there()!
    expect([sent.rating ?? 0, sent.episodes!.length]).toEqual(
      what === 'rates' ? [5, 0] : [0, 1],
    )
    later()
    site.runUntil(Date.now())
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    const is = there()!
    expect([is.rating ?? null, is.episodes]).toEqual([null, []])
    expect(is.status).toBe('plantowatch')
  },
)

/** What each title is like, and what the undo leaves with nothing cut. */
const CUT: [string, SimklItem][] = [
  ['a show', show],
  ['a show on hold', { ...show, status: 'hold' }],
  [
    'a completed show with no days',
    {
      ...show,
      status: 'completed',
      watchedAt: null,
      episodes: DAYS.map(([s, n]) => [s, n, null as never]),
    },
  ],
  ['a dropped show', { ...show, status: 'dropped' }],
  ['a planned show', { ...show, status: 'plantowatch', episodes: [] }],
  ['a film', film],
]
const isOf = (one: SimklItem | undefined) =>
  one && {
    status: one.status,
    rating: one.rating ?? null,
    episodes: one.episodes?.map(([s, n]) => [s, n]) ?? [],
  }

test.each(CUT)(
  'an undo of %s ends the same wherever it is cut',
  async (_, was) => {
    const { there, undo } = await outOfSimkl(was)
    await undo()
    const whole = isOf(there())
    // A show never goes there as completed: that would mark all of it.
    expect(whole).toMatchObject({
      status:
        was.status === 'completed' && was !== film ? 'watching' : was.status,
      rating: 8,
      episodes: was.episodes?.map(([s, n]) => [s, n]) ?? [],
    })
    vi.useRealTimers()
    for (const how of ['down', 'lost', 'taken', 'dies'] as const) {
      let wasCut = true
      let at = 1
      for (; wasCut; at++) {
        const scene = await outOfSimkl(was)
        const { undo, sync, there, restart, logins, site } = scene
        const lives =
          how === 'dies'
            ? diesAt(logins, at)
            : cutsAt(site, (one) => one.install(), at, how, logins)
        await untilCut(undo(), how)
        wasCut = lives()
        if (how === 'dies') await restart()
        for (let i = 0; i < 4; i++) {
          later(7 * 3_600_000)
          site.runUntil(Date.now())
          await sync()
        }
        expect([how, at, isOf(there())]).toEqual([how, at, whole])
        vi.useRealTimers()
      }
      // The last round had nothing left to cut.
      expect([how, at > 4]).toEqual([how, true])
    }
  },
)

test('what the Finder puts there again itself is not hers: the undo puts back all of the old one', async () => {
  const { run, sync, there, undo } = await outOfSimkl(show)
  await run(
    markEpisodes({
      person,
      show: HARBOR,
      episodes: [EPISODES[2]!],
      date: '2026-11-19',
    }),
  )
  await sync(3)
  expect(isOf(there())).toEqual({
    status: 'watching',
    rating: null,
    episodes: [[2, 1]],
  })
  later()
  await undo()
  expect(isOf(there())).toEqual(isOf(show))
})

test('one she made again stays hers while the undo of another is cut', async () => {
  for (const how of ['down', 'lost', 'taken', 'dies'] as const) {
    let wasCut = true
    let at = 1
    for (; wasCut; at++) {
      const scene = await outOfSimkl(show, {
        ...show,
        simkl: 9000,
        ids: { imdb: 'tt8800000' },
      })
      const { undo, sync, now, restart, logins, remakes, site } = scene
      remakes({ status: 'watching', episodes: DAYS.slice(0, 1) })
      const hers = isOf(now()[0])
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, (one) => one.install(), at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      if (how === 'dies') await restart()
      for (let i = 0; i < 4; i++) {
        later(7 * 3_600_000)
        site.runUntil(Date.now())
        await sync()
      }
      expect([how, at, ...now().map(isOf)]).toEqual([how, at, hers, isOf(show)])
      vi.useRealTimers()
    }
    // The last round had nothing left to cut.
    expect([how, at > 4]).toEqual([how, true])
  }
})

test('what she does here between two tries of an undo does not end it', async () => {
  const { site, sync, there, undo, run } = await outOfSimkl(show)
  site.refuses.add('/sync/ratings')
  await undo()
  await sync(3)
  expect(isOf(there())).toMatchObject({
    rating: null,
    episodes: [
      [1, 1],
      [1, 2],
    ],
  })
  await run(
    markEpisodes({
      person,
      show: HARBOR,
      episodes: [EPISODES[2]!],
      date: '2026-11-19',
    }),
  )
  await sync(2)
  expect(there()!.episodes).toHaveLength(3)
  site.refuses.clear()
  for (let i = 0; i < 3; i++) {
    later(7 * 3_600_000)
    site.runUntil(Date.now())
    await sync()
  }
  expect(there()!.rating).toBe(8)
})

test.each([
  ['rates it', { rating: 4 }],
  ['goes on with it', { episodes: [...DAYS, [2, 1, OLD]] }],
] as const)(
  'she %s there before a cut undo gave it its list back: she is watching it',
  async (_, edit) => {
    const { site, sync, there, undo } = await outOfSimkl({
      ...show,
      status: 'hold',
    })
    site.refuses.add('/sync/add-to-list')
    await undo()
    expect(isOf(there())).toEqual(isOf(show))
    later()
    site.runUntil(Date.now())
    const at = new Date().toISOString()
    site.put({
      ...there()!,
      ...edit,
      ratedAt: at,
      watchedAt: at,
    } as SimklItem)
    const hers = isOf(there())
    site.refuses.clear()
    for (let i = 0; i < 3; i++) {
      later(7 * 3_600_000)
      site.runUntil(Date.now())
      await sync()
    }
    expect(isOf(there())).toEqual(hers)
  },
)
