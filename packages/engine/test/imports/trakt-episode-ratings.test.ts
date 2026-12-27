import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordingsCopy } from '../sources/support.ts'
import { expect, test, vi } from 'vite-plus/test'
import {
  episodeHistory,
  makeEngine,
  markEpisodes,
  progress,
  reloadData,
  syncService,
  syncServices,
  type Outcome,
  type ServiceTitle,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'

const person = 'teo'
const show = 'tt9050701'
const episode = 'tt9050711'
const title: ServiceTitle = { kind: 'episode', ids: { imdb: episode } }
const at = '2026-11-01T15:00:00Z'

const ok = async <A>(result: Promise<Outcome<A>>) => {
  const done = await result
  if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
  return done.output
}

const useTrakt = (...others: FakeService[]) => {
  const trakt = Object.assign(
    new FakeService({ id: 'trakt', sinceCursor: false }).connect(person),
    { episodeIds: true as const },
  )
  const engine = makeEngine(useFixture().vars, { services: [trakt, ...others] })
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  const history = async () =>
    (await ok(engine.run(episodeHistory(person)))).flatMap((series) =>
      series.seasons.flatMap((season) => season.episodes),
    )
  return { engine, trakt, sync, history }
}

test('a Finder episode rating sent to Trakt survives repeated full reads without another write', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 8 })),
  )
  await sync()
  expect(trakt.list(person)).toContainEqual(
    expect.objectContaining({ change: 'rated', title, rating: 8 }),
  )
  const sent = trakt.written.length
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8 }),
  )
  expect(trakt.written).toHaveLength(sent)
})

test('Trakt ratings stay with the right episodes, independent of watch order and date', async ({
  onTestFinished,
}) => {
  const fixture = useFixture()
  const folder = recordingsCopy(fixture)
  const trakt = new FakeService({ id: 'trakt' }).connect(person)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: folder },
    { trakt: trakt.connection },
  )
  onTestFinished(() => engine.dispose())
  const other = 'tt9050712'
  writeFileSync(
    join(folder, 'trakt', 'get-me-history-episodes-1.json'),
    JSON.stringify([{ episode: { ids: { imdb: episode } }, watched_at: at }]),
  )
  writeFileSync(
    join(folder, 'trakt', 'get-me-ratings-episodes.json'),
    JSON.stringify([
      { episode: { ids: { imdb: other } }, rating: 5, rated_at: at },
      {
        episode: { ids: { imdb: episode } },
        rating: 7,
        rated_at: '2026-11-10T08:00:00Z',
      },
    ]),
  )
  const read = () =>
    ok(engine.run(syncService({ person, service: 'trakt', asked: true })))
  expect(await read()).toMatchObject({ status: 'synced' })
  expect(await read()).toMatchObject({ status: 'synced' })
  const history = await ok(engine.run(episodeHistory(person)))
  expect(
    history.find((series) => series.show === show)?.seasons[0]?.episodes,
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ episode, rating: 7, date: '2026-11-01' }),
      expect.objectContaining({ episode: other, rating: 5, date: null }),
    ]),
  )
})

test('Trakt can change and clear a rating without removing the episode', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  trakt.does(
    person,
    { change: 'rated', title, rating: 6, at },
    { change: 'watched', title, at },
  )
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 6 }),
  )
  trakt.does(person, {
    change: 'rated',
    title,
    rating: 9,
    at: '2026-11-10T08:00:00Z',
  })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 9 }),
  )
  trakt.does(person, { change: 'unrated', title })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: null, date: '2026-11-01' }),
  )
  expect(trakt.written).toEqual([])
})

const watchesSent = (service: FakeService) =>
  service.written
    .flatMap((batch) => batch.changes)
    .filter((change) => change.change === 'watched')

test('a Trakt rating alone never sends a watch to Trakt or another service', async ({
  onTestFinished,
}) => {
  const other = new FakeService({ id: 'simkl' }).connect(person)
  const { engine, trakt, sync, history } = useTrakt(other)
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, rating: 8, at })
  await sync()
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toEqual([])
  trakt.does(person, { change: 'watched', title, at: null })
  await sync()
  await sync()
  expect(watchesSent(other)).toHaveLength(1)
  expect(trakt.written).toEqual([])
})

test('removing a Trakt rating alone leaves no Finder watch to send', async ({
  onTestFinished,
}) => {
  const other = new FakeService({ id: 'simkl' }).connect(person)
  const { engine, trakt, sync, history } = useTrakt(other)
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, rating: 8, at })
  await sync()
  trakt.does(person, { change: 'unrated', title })
  await sync()
  await sync()
  expect(await history()).not.toContainEqual(
    expect.objectContaining({ episode }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toEqual([])
})

test('removing a Trakt watch keeps its independent rating until that is removed too', async ({
  onTestFinished,
}) => {
  const other = new FakeService({ id: 'simkl' }).connect(person)
  const { engine, trakt, sync, history } = useTrakt(other)
  onTestFinished(() => engine.dispose())
  trakt.does(
    person,
    { change: 'watched', title, at },
    { change: 'rated', title, rating: 8, at },
  )
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: '2026-11-01' }),
  )
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toHaveLength(1)
  trakt.does(person, { change: 'unrated', title })
  await sync()
  await sync()
  expect(await history()).not.toContainEqual(
    expect.objectContaining({ episode }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toHaveLength(1)
})

test('a Finder rating survives removing just its watch on Trakt', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.parse('2026-11-20T15:00:00Z'))
  onTestFinished(() => clock.mockRestore())
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 8 })),
  )
  await sync()
  await sync()
  const sent = trakt.written.length
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written).toHaveLength(sent)
  clock.mockReturnValue(Date.parse('2026-11-22T15:00:00Z'))
  trakt.does(person, { change: 'watched', title, at: '2026-11-21T16:00:00Z' })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: '2026-11-21' }),
  )
  expect(trakt.written).toHaveLength(sent)
})

test('Finder can mark an undated watch again after Trakt removed it but kept the rating', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.parse('2026-11-20T15:00:00Z'))
  onTestFinished(() => clock.mockRestore())
  const mark = () =>
    ok(engine.run(markEpisodes({ person, show, episodes: [episode] })))
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 8 })),
  )
  await sync()
  await sync()
  expect((await mark()).already).toHaveLength(1)
  const watching = async () =>
    (await ok(engine.run(progress({ person })))).shows.some(
      (row) => row.show === show,
    )
  expect(await watching()).toBe(true)
  const sent = trakt.written.length
  clock.mockReturnValue(Date.parse('2026-11-21T15:00:00Z'))
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await sync()
  expect(trakt.written).toHaveLength(sent)
  await ok(engine.run(reloadData))
  expect(await watching()).toBe(false)
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  clock.mockReturnValue(Date.parse('2026-11-22T15:00:00Z'))
  expect((await mark()).marked).toHaveLength(1)
  expect(await watching()).toBe(true)
  expect((await mark()).already).toHaveLength(1)
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written.slice(sent)).toEqual([
    { person, changes: [{ change: 'watched', title, at: null }] },
  ])
})

test.each([true, false])(
  'an imported watch and a separate Trakt rating both survive (rating first: %s)',
  async (ratingFirst) => {
    const other = new FakeService({ id: 'simkl' }).connect(person)
    const { engine, trakt, history } = useTrakt(other)
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      other.does(person, {
        change: 'watched',
        title: { kind: 'episode', ids: { imdb: show }, season: 1, number: 1 },
        at,
      })
      const rating = () =>
        ok(engine.run(syncService({ person, service: 'trakt', asked: true })))
      const watch = () =>
        ok(engine.run(syncService({ person, service: 'simkl', asked: true })))
      await (ratingFirst ? rating() : watch())
      await (ratingFirst ? watch() : rating())
      await ok(engine.run(reloadData))
      expect(await history()).toContainEqual(
        expect.objectContaining({ episode, rating: 7, date: '2026-11-01' }),
      )
      expect((await ok(engine.run(progress({ person })))).shows).toContainEqual(
        expect.objectContaining({ show }),
      )
    } finally {
      await engine.dispose()
    }
  },
)
