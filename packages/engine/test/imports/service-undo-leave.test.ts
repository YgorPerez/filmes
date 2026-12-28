import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  episodeHistory,
  forgetService,
  makeEngine,
  markEpisodes,
  personRate,
  personSeen,
  type ServiceChange,
  type ServiceId,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
} from '../../src/index.ts'
import { NARUTO, useAnime as animeOf } from '../anime-shows.ts'
import { useFixture as fixtureOf } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'
import { malScene, naruto, row, SHOW } from './mal-scene.ts'
import { FILMS, liveOf, ok, person, rated, watched } from './two-services.ts'

// She undoes what went to one service, and then disconnects another one, which had said it (#5063).

const LIVE = ['trakt', 'simkl', 'anilist', 'kitsu'] as const
const PAIRS = LIVE.flatMap((from) =>
  LIVE.filter((to) => to !== from).map((to) => [from, to] as const),
)

const FILM = FILMS[0]!
const HARBOR = 'tt9050701'
const EPISODES = ['tt9050711', 'tt9050712']
const episode = (number: number): ServiceChange => ({
  change: 'watched',
  title: { kind: 'episode', ids: { imdb: HARBOR }, season: 1, number },
  at: '2026-10-02T21:00:00Z',
})

const useBoth = (from: ServiceId, to: ServiceId) => {
  const fixture = fixtureOf()
  const [first, second] = [from, to].map((id) =>
    new FakeService({ id, sinceCursor: false }).connect(person),
  ) as [FakeService, FakeService]
  const third = new FakeService({
    id: LIVE.find((id) => id !== from && id !== to)!,
    sinceCursor: false,
  })
  const engine = makeEngine(fixture.vars, {
    services: [liveOf(first), liveOf(second), liveOf(third)],
  })
  onTestFinished(() => engine.dispose())
  const run = <A, F>(effect: Parameters<typeof engine.run<A, F>>[0]) =>
    ok(engine.run(effect))
  return {
    first,
    second,
    /** Not connected yet. */
    third,
    run,
    sync: async (times = 1) => {
      for (let i = 0; i < times; i++)
        await run(syncServices({ person, asked: true }))
    },
    there: () =>
      second
        .list(person)
        .map((one) => [one.change, one.title.number ?? one.title.ids.imdb]),
    undo: () => run(undoServiceSends({ person, service: to })),
    leaves: async () => {
      first.disconnect(person)
      await run(forgetService({ person, service: from }))
    },
  }
}

test.each(
  PAIRS.flatMap((pair) => [false, true].map((too) => [...pair, too] as const)),
)(
  'she disconnects %s: what she undid on %s does not go there again (she has it here too: %s)',
  async (from, to, too) => {
    const { first, second, run, sync, there, undo, leaves } = useBoth(from, to)
    first.does(person, watched(FILM), rated(FILM, 8), episode(1), episode(2))
    await sync(3)
    if (too) {
      await run(personSeen({ person, film: FILM, watched: '2026-11-18' }))
      await run(personRate({ person, ratings: [{ film: FILM, rating: 8 }] }))
      await run(
        markEpisodes({
          person,
          show: HARBOR,
          episodes: EPISODES,
          date: '2026-11-18',
        }),
      )
      await sync(2)
    }
    expect(there().length).toBeGreaterThan(3)
    await undo()
    await sync()
    expect(there()).toEqual([])
    const writes = second.written.length
    await leaves()
    await sync(3)
    expect(there()).toEqual([])
    expect(second.written.length).toBe(writes)
    // What she does herself from then on is one as ever.
    await run(personRate({ person, ratings: [{ film: FILM, rating: 5 }] }))
    await sync(2)
    expect(there()).toContainEqual(['rated', FILM])
  },
)

test.each(PAIRS)(
  'she disconnects %s: the Nota of hers that the undo put back on %s stays',
  async (from, to) => {
    const { first, second, third, run, sync, undo, leaves } = useBoth(from, to)
    second.does(person, watched(FILM), rated(FILM, 6, '2026-10-01T21:00:00Z'))
    await sync(2)
    first.does(person, rated(FILM, 9, '2026-10-05T21:00:00Z'))
    await sync(2)
    const nota = () =>
      second
        .list(person)
        .flatMap((one) => (one.change === 'rated' ? [one.rating] : []))
    expect(nota()).toEqual([9])
    await undo()
    await sync()
    expect(nota()).toEqual([6])
    await leaves()
    await sync(3)
    expect(nota()).toEqual([6])
    // It is the one she has by now, for any other service too.
    third.connect(person)
    await sync(3)
    expect(third.list(person)).toContainEqual(
      expect.objectContaining({
        change: 'rated',
        rating: 6,
      }),
    )
    expect(nota()).toEqual([6])
    await run(personRate({ person, ratings: [{ film: FILM, rating: 5 }] }))
    await sync(2)
    expect(nota()).toEqual([5])
  },
)

test.each(PAIRS)(
  'she disconnects %s: a removal she undid on %s does not go there again',
  async (from, to) => {
    const { first, second, third, run, sync, there, undo, leaves } = useBoth(
      from,
      to,
    )
    first.does(person, episode(1), episode(2))
    second.does(person, episode(1), episode(2))
    await sync(2)
    const history = async () =>
      JSON.stringify(await run(episodeHistory(person)))
    expect(await history()).toContain(EPISODES[0])
    await run(unmarkEpisodes({ person, episodes: EPISODES }))
    await sync(2)
    expect(there().filter(([change]) => change === 'watched')).toEqual([])
    await undo()
    await sync()
    const back = there()
    expect(back).toHaveLength(2)
    const writes = second.written.length
    await leaves()
    await sync(3)
    expect(there()).toEqual(back)
    expect(second.written.length).toBe(writes)
    // Taken out here, they stay out of here, and go to no other one.
    expect(await history()).not.toContain(EPISODES[0])
    third.connect(person)
    await sync(3)
    expect(
      third.list(person).filter(({ change }) => change === 'watched'),
    ).toEqual([])
  },
)

test.each(LIVE)(
  'she disconnects %s: what she undid on MyAnimeList does not go there again',
  async (from) => {
    const first = new FakeService({ id: from, sinceCursor: false }).connect(
      person,
    )
    const s = await malScene(animeOf(), { others: [liveOf(first)] })
    s.site.put(SHOW, 'watching', 0)
    await s.file(row(SHOW, 'watching', 0))
    first.does(
      person,
      ...[1, 2, 3].map((number): ServiceChange => ({
        change: 'watched',
        title: { kind: 'episode', ids: { imdb: NARUTO }, season: 1, number },
        at: '2026-10-02T21:00:00Z',
      })),
    )
    await s.sync()
    await s.sync()
    expect(s.there(SHOW)).toBe('watching 3 0')
    // She has them here too.
    await s.mark(NARUTO, [naruto(1), naruto(2), naruto(3)])
    await s.sync()
    await s.undo()
    await s.sync()
    expect(s.there(SHOW)).toBe('watching 0 0')
    s.sent()
    first.disconnect(person)
    await s.run(forgetService({ person, service: from }))
    await s.sync()
    await s.sync()
    expect(s.sent()).toEqual([])
    await s.mark(NARUTO, [naruto(4)])
    await s.sync()
    expect(s.there(SHOW)).toMatch(/^watching [^0]/)
  },
)

test.each(LIVE)(
  'she disconnects MyAnimeList: what she undid on %s does not go there again',
  async (to) => {
    const other = new FakeService({ id: to, sinceCursor: false }).connect(
      person,
    )
    const s = await malScene(animeOf(), { others: [liveOf(other)] })
    await s.mark(NARUTO, [naruto(1), naruto(2)])
    await s.create()
    await s.sync()
    const there = () =>
      other.list(person).filter(({ change }) => change === 'watched')
    expect(there()).toHaveLength(2)
    await s.run(undoServiceSends({ person, service: to }))
    await s.sync()
    expect(there()).toEqual([])
    await s.disconnect()
    await s.sync()
    await s.sync()
    expect(there()).toEqual([])
    await s.mark(NARUTO, [naruto(3)])
    await s.sync()
    expect(there()).toHaveLength(1)
  },
)
