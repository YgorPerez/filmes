import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordingsCopy } from '../sources/support.ts'
import { expect, test } from 'vite-plus/test'
import {
  episodeHistory,
  makeEngine,
  markEpisodes,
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

const useTrakt = () => {
  const trakt = Object.assign(
    new FakeService({ id: 'trakt', sinceCursor: false }).connect(person),
    { episodeIds: true as const },
  )
  const engine = makeEngine(useFixture().vars, { services: [trakt] })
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
