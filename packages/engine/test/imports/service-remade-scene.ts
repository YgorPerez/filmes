// Titles that the Finder took out of Simkl, and the undo of that (#4952), for the files of `service-remade*.test.ts`.
import { expect, onTestFinished, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  makeEngine,
  type ServiceConnection,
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

export const HARBOR = 'tt9050701'
export const EPISODES = ['tt9050711', 'tt9050712', 'tt9050713']
export const OLD = '2026-10-02T21:00:00Z'
export const DAYS: [number, number, string][] = [
  [1, 1, '2026-10-01T21:00:00Z'],
  [1, 2, OLD],
]
export const show: SimklItem = {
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
export const simklFilm: SimklItem = {
  kind: 'movies',
  simkl: 77,
  ids: { imdb: FILMS[0]! },
  title: 'Seen',
  status: 'completed',
  watchedAt: OLD,
  rating: 8,
  ratedAt: OLD,
}

export const later = (ms = 3_600_000) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + ms)
}

/** All of hers on Simkl, and taken out there by the Finder an hour ago. */
export const outOfSimkl = async (...all: SimklItem[]) => {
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

/** What the undo of one leaves, by what it says. */
export const isOf = (one: SimklItem | undefined) =>
  one && {
    status: one.status,
    rating: one.rating ?? null,
    episodes: one.episodes?.map(([s, n]) => [s, n]) ?? [],
  }

/** Undoes it once for each point where it may be cut, and each way. */
export const endsTheSame = async (was: SimklItem) => {
  const { there, undo } = await outOfSimkl(was)
  await undo()
  const whole = isOf(there())
  // A show never goes there as completed: that would mark all of it.
  expect(whole).toMatchObject({
    status:
      was.status === 'completed' && was !== simklFilm ? 'watching' : was.status,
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
}
