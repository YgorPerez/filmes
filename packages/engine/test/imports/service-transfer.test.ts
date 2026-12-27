import { useAnime, TITAN, TITAN_SEASONS, episodeId } from '../anime-shows.ts'
import { Effect } from 'effect'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordingsCopy } from '../sources/support.ts'
import { afterEach, expect, test } from 'vite-plus/test'
import {
  SourceFailure,
  forgetService,
  markEpisodes,
  personRate,
  personRatingsOf,
  reloadData,
  showStates,
  makeEngine,
  syncServices,
  type Engine,
  type ServiceChange,
  type ServiceTitle,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'

const person = 'teo'
const engines: Engine[] = []
afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.dispose()
})

const title: ServiceTitle = { kind: 'show', ids: { imdb: 'tt9050701' } }
const at = '2026-10-02T21:00:00Z'
const episode = (number: number): ServiceChange => ({
  change: 'watched',
  title: { ...title, kind: 'episode', season: 1, number },
  at,
})
const useServices = () => {
  const first = new FakeService({ id: 'simkl' }).connect(person)
  const second = new FakeService({ id: 'kitsu', sinceCursor: false }).connect(
    person,
  )
  const mal = new FakeService({ id: 'myanimelist', writeOnly: true }).connect(
    person,
  )
  const engine = makeEngine(useFixture().vars, {
    services: [first, second, mal],
  })
  engines.push(engine)
  const sync = async () => {
    const done = await engine.run(syncServices({ person, asked: true }))
    if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
    return done.output
  }
  return { first, second, sync, engine, mal }
}

test('each service gets just the missing episode and no echo on the next run', async () => {
  const { first, second, sync } = useServices()
  first.does(person, episode(1))
  second.does(person, episode(2))
  await sync()
  for (const service of [first, second])
    expect(service.list(person)).toEqual(
      expect.arrayContaining([episode(1), episode(2)]),
    )
  const before = first.written.length + second.written.length
  await sync()
  expect(first.written.length + second.written.length).toBe(before)
})

test('the newest rating and status win independently, including in the Finder', async () => {
  const { first, second, sync, engine } = useServices()
  const old = '2026-09-30T21:00:00Z'
  first.does(
    person,
    { title, change: 'rated', rating: 7, at: old },
    { title, change: 'state', state: 'paused', at },
  )
  second.does(
    person,
    { title, change: 'rated', rating: 9, at },
    { title, change: 'state', state: 'left', at: old },
  )
  await sync()
  for (const service of [first, second])
    expect(service.list(person)).toEqual(
      expect.arrayContaining([
        { title, change: 'rated', rating: 9, at },
        { title, change: 'state', state: 'paused', at },
      ]),
    )
  expect((await engine.run(showStates({ person }))).output).toMatchObject({
    shows: [{ show: 'tt9050701', state: 'paused' }],
  })
})

test('the first send skips a write-only service, then it gets the Finder result, even after an outage', async () => {
  const { first, second, mal, sync, engine } = useServices()
  first.does(person, episode(1))
  await sync()
  expect(mal.written).toEqual([])
  await engine.run(
    markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050712'] }),
  )
  second.down()
  await sync()
  expect(mal.list(person)).toEqual([
    expect.objectContaining({ title: episode(2).title, change: 'watched' }),
  ])
  second.up()
  await sync()
  expect(second.list(person)).toContainEqual(
    expect.objectContaining({ title: episode(2).title }),
  )
  first.does(person, { title, change: 'rated', rating: 6, at })
  await sync()
  expect(mal.list(person)).toContainEqual({
    title,
    change: 'rated',
    rating: 6,
    at,
  })
  await engine.run(
    personRate({ person, ratings: [{ film: 'tt9050701', rating: 9 }] }),
  )
  await sync()
  expect(mal.list(person)).toContainEqual(
    expect.objectContaining({ title, change: 'rated', rating: 9 }),
  )
  expect(mal.written).toHaveLength(3)
})

test('concurrent runs do not send twice, a later deletion propagates, and an unknown title never goes out', async () => {
  const { first, second, sync, mal } = useServices()
  first.does(person, episode(1), {
    title: { kind: 'film', ids: { imdb: 'tt9999901' } },
    change: 'rated',
    rating: 9,
    at,
  })
  await Promise.all([sync(), sync()])
  expect(second.written.flatMap((batch) => batch.changes)).toEqual([episode(1)])
  await sync()
  second.does(person, { title: episode(1).title, change: 'unwatched' })
  await sync()
  expect(first.list(person)).not.toContainEqual(episode(1))
  expect(mal.list(person)).toEqual([])
})

test('the Finder drops a deleted episode immediately, even if another service is offline', async () => {
  const { first, second, sync, engine } = useServices()
  first.does(person, episode(1))
  await sync()
  await sync()
  second.down()
  first.does(person, { change: 'unwatched', title: episode(1).title })
  await sync()
  expect(
    (
      await engine.run(
        markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
      )
    ).output,
  ).toMatchObject({ marked: [{ episode: 'tt9050711' }] })
})

test('a Trakt episode by its own IMDb number comes in and the player sends the other one by its own number', async () => {
  const fixture = useFixture()
  const folder = recordingsCopy(fixture)
  const first = new FakeService({ id: 'trakt' }).connect(person)
  const second = new FakeService({ id: 'simkl' }).connect(person)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: folder },
    { trakt: first.connection, services: [second] },
  )
  engines.push(engine)
  writeFileSync(
    join(folder, 'trakt', 'get-me-history-episodes-1.json'),
    JSON.stringify([
      { episode: { ids: { imdb: 'tt9050711' } }, watched_at: at },
    ]),
  )
  const body = {
    episodes: [{ ids: { imdb: 'tt9050712' }, watched_at: 'released' }],
  }
  const hash = createHash('sha256')
    .update(JSON.stringify(body))
    .digest('hex')
    .slice(0, 12)
  writeFileSync(
    join(folder, 'trakt', 'post-history-' + hash + '.json'),
    JSON.stringify({
      request: { path: '/sync/history', body },
      response: { not_found: { episodes: [] } },
    }),
  )
  await engine.run(
    markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050712'] }),
  )
  expect(
    (await engine.run(syncServices({ person, asked: true }))).exitCode,
  ).toBe(0)
  expect(second.list(person)).toContainEqual(episode(1))
  expect(second.list(person)).toContainEqual({ ...episode(2), at: null })
  expect((await first.connection.lastSync!(person))?.failure).toBeNull()
})

test('a site with its own numbering receives only a certain match, in its own part', async () => {
  const { fixture, vars, add, update } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const mal = new FakeService({
    id: 'myanimelist',
    numbers: ['mal'],
    writeOnly: true,
  }).connect(person)
  const engine = makeEngine({ ...fixture.vars, ...vars }, { services: [mal] })
  engines.push(engine)
  await engine.run(syncServices({ person, asked: true }))
  await engine.run(
    markEpisodes({ person, show: TITAN, episodes: [episodeId(TITAN, 3, 13)] }),
  )
  await engine.run(
    markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
  )
  expect(
    (await engine.run(syncServices({ person, asked: true }))).exitCode,
  ).toBe(0)
  expect(mal.list(person)).toEqual([
    {
      title: { kind: 'episode', anime: true, ids: { mal: '38524' }, number: 1 },
      change: 'watched',
      at: null,
    },
  ])
})

test('a later change on the very same day wins in the Finder and survives reload', async () => {
  const { first, second, engine, sync } = useServices()
  const rating = async () =>
    (await engine.run(personRatingsOf({ person, films: ['tt9050701'] }))).output
  second.does(person, { change: 'rated', title, rating: 4, at })
  first.does(person, {
    change: 'rated',
    title,
    rating: 8,
    at: '2026-10-02T21:01:00Z',
  })
  await sync()
  expect(await rating()).toEqual({ tt9050701: 8 })
  second.does(person, {
    change: 'rated',
    title,
    rating: 9,
    at: '2026-10-02T21:02:00Z',
  })
  await sync()
  expect((await engine.run(reloadData)).exitCode).toBe(0)
  expect(await rating()).toEqual({ tt9050701: 9 })
})

test('disconnect discards the old account baseline and never exports its orphaned rating', async () => {
  const { first, second, sync, engine } = useServices()
  second.down()
  first.does(person, { title, change: 'rated', rating: 9, at })
  await sync()
  first.disconnect(person)
  expect(
    (await engine.run(forgetService({ person, service: 'simkl' }))).exitCode,
  ).toBe(0)
  second.up()
  await sync()
  expect(second.list(person)).toEqual([])
})

test('a local rating made while another service is answering wins, even when one grant store fails', async () => {
  const fixture = useFixture()
  const first = new FakeService({ id: 'simkl' }).connect(person, [
    { change: 'rated', title, rating: 5, at },
  ])
  const down = new FakeService({ id: 'anilist' }).connect(person)
  const offline = {
    ...down,
    write: down.write,
    connection: {
      ...down.connection,
      connected: async () => {
        throw new Error('offline')
      },
    },
  }
  const other = makeEngine(fixture.vars)
  const service = {
    ...first,
    write: first.write,
    read: (slug: string, cursor: string | null) =>
      Effect.andThen(
        Effect.promise(() =>
          other.run(
            personRate({ person, ratings: [{ film: 'tt9050701', rating: 7 }] }),
          ),
        ),
        first.read!(slug, cursor),
      ),
  }
  const engine = makeEngine(fixture.vars, { services: [offline, service] })
  engines.push(engine, other)
  expect(
    (await engine.run(syncServices({ person, asked: true }))).exitCode,
  ).toBe(0)
  expect(first.list(person)).toContainEqual(
    expect.objectContaining({ change: 'rated', title, rating: 7 }),
  )
})

test('a refused write waits for Retry-After even on an explicit run and catches up just once', async () => {
  const fixture = useFixture()
  const first = new FakeService({ id: 'simkl' }).connect(person, [episode(1)])
  const second = new FakeService({ id: 'kitsu' }).connect(person)
  let attempts = 0
  const service = {
    ...second,
    write: (slug: string, changes: readonly ServiceChange[]) =>
      ++attempts === 1
        ? Effect.fail(
            new SourceFailure({
              reason: 'HTTP 429',
              transient: true,
              retryAfter: 30,
            }),
          )
        : second.write(slug, changes),
  }
  const engine = makeEngine(fixture.vars, { services: [first, service] })
  engines.push(engine)
  const run = () => engine.run(syncServices({ person, asked: true }))
  await run()
  await run()
  expect(attempts).toBe(1)
  const record = await second.connection.lastSync!(person)
  expect(record?.failure).toBe('HTTP 429')
  await second.connection.keepSync!(person, { ...record!, waitUntil: null })
  await run()
  expect(second.list(person)).toEqual([episode(1)])
  await run()
  expect(attempts).toBe(2)
})
