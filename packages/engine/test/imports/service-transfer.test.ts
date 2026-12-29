import { useAnime, TITAN, TITAN_SEASONS, episodeId } from '../anime-shows.ts'
import { Effect } from 'effect'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { recordingsCopy } from '../sources/support.ts'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  SourceFailure,
  episodeHistory,
  forgetService,
  history,
  importSimkl,
  personEdit,
  personSeen,
  syncService,
  markEpisodes,
  unmarkEpisodes,
  personRate,
  personRatingsOf,
  reloadData,
  showStates,
  setShowState,
  makeEngine,
  syncServices,
  type Engine,
  type LiveService,
  type ServiceChange,
  type ServiceTitle,
  type ServiceRead,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { besidesState, FakeService } from '../sources/fake-service.ts'

const asLiveService = (fake: FakeService): LiveService => ({
  id: fake.id,
  name: fake.name,
  numbers: fake.numbers,
  scale: fake.scale,
  connection: fake.connection,
  read: fake.read && ((...args) => fake.read!(...args)),
  write: (...args) => fake.write(...args),
  account: fake.account,
  ...(fake.oneEntry && { oneEntry: fake.oneEntry }),
})

const person = 'teo'
const engines: Engine[] = []
afterEach(async () => {
  vi.restoreAllMocks()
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
  expect(
    besidesState(second.written.flatMap((batch) => batch.changes)),
  ).toEqual([episode(1)])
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
    JSON.stringify({
      pages: 1,
      count: 1,
      items: [{ episode: { ids: { imdb: 'tt9050711' } }, watched_at: at }],
    }),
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
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T12:00:00Z'))
  const fixture = useFixture()
  const first = new FakeService({ id: 'simkl' }).connect(person, [
    { change: 'rated', title, rating: 5, at: '2026-11-20T09:00:00Z' },
  ])
  const down = new FakeService({ id: 'anilist' }).connect(person)
  const offline = {
    ...asLiveService(down),
    connection: {
      ...down.connection,
      connected: async () => {
        throw new Error('offline')
      },
    },
  }
  const other = makeEngine(fixture.vars)
  const service = {
    ...asLiveService(first),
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
    ...asLiveService(second),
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
  expect(besidesState(second.list(person))).toEqual([episode(1)])
  await run()
  expect(attempts).toBe(2)
})

test('incremental reads without an echo neither erase nor repeat a successful send', async () => {
  const first = new FakeService({ id: 'simkl' }).connect(person)
  const second = new FakeService({ id: 'trakt' }).connect(person, [episode(1)])
  let silent = true
  const quiet: LiveService = {
    ...asLiveService(first),
    read: (slug, cursor) =>
      silent && cursor !== null
        ? Effect.succeed({ changes: [], cursor, whole: false })
        : first.read!(slug, cursor),
  }
  const engine = makeEngine(useFixture().vars, { services: [quiet, second] })
  engines.push(engine)
  const sync = async () =>
    expect(
      (await engine.run(syncServices({ person, asked: true }))).exitCode,
    ).toBe(0)
  await sync()
  await sync()
  await sync()
  expect(second.list(person)).toEqual([episode(1)])
  expect(first.written).toHaveLength(1)
  silent = false
  await sync()
  first.does(person, { change: 'unwatched', title: episode(1).title })
  await sync()
  expect(second.list(person)).toEqual([])
})

test('first sync compares a local rating by its original date', async () => {
  const { first, second, engine, sync } = useServices()
  await engine.run(
    personRate({ person, ratings: [{ film: 'tt9050701', rating: 5 }] }),
  )
  const newest = {
    title,
    change: 'rated',
    rating: 8,
    at: '2026-11-21T01:02:03Z',
  } as const
  first.does(person, newest)
  await sync()
  await sync()
  expect(first.written).toEqual([])
  expect(second.list(person)).toContainEqual(newest)
  expect(
    (await engine.run(personRatingsOf({ person, films: ['tt9050701'] })))
      .output,
  ).toEqual({ tt9050701: 8 })
})

test.each([false, true])(
  'part scores and states survive reversed order (%s) and repeated reads',
  async (reversed) => {
    const { fixture, vars, add, update } = useAnime()
    add(TITAN, TITAN_SEASONS)
    await update()
    const part = (mal: string): ServiceTitle => ({
      kind: 'show',
      anime: true,
      ids: { mal },
    })
    const later = '2026-10-03T21:00:00Z'
    const parts: ServiceChange[] = [
      { title: part('25777'), change: 'rated', rating: 6, at },
      { title: part('38524'), change: 'rated', rating: 10, at: later },
      { title: part('25777'), change: 'state', state: 'left', at },
      { title: part('38524'), change: 'state', state: 'paused', at: later },
    ]
    const first = new FakeService({ id: 'kitsu', numbers: ['mal'] }).connect(
      person,
      reversed ? parts.toReversed() : parts,
    )
    const second = new FakeService({ id: 'trakt' }).connect(person)
    const third = new FakeService({
      id: 'anilist',
      numbers: ['anilist'],
    }).connect(person)
    const engine = makeEngine(
      { ...fixture.vars, ...vars },
      { services: [first, second, third] },
    )
    engines.push(engine)
    for (let i = 0; i < 3; i++)
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
    expect(first.written).toEqual([])
    expect(second.list(person)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ change: 'rated', rating: 8 }),
        expect.objectContaining({ change: 'state', state: 'paused' }),
      ]),
    )
    expect(third.list(person)).toEqual(
      expect.arrayContaining(
        parts.map((change) => ({
          ...change,
          title: {
            kind: 'show',
            anime: true,
            ids: {
              anilist: change.title.ids.mal === '25777' ? '20958' : '104578',
            },
          },
        })),
      ),
    )
    expect(third.written).toHaveLength(1)
  },
)

test('first sync compares the instant a local state changed and keeps the Finder on a tie', async () => {
  const { first, second, engine, sync } = useServices()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at))
  const series = 'tt9050701'
  await engine.run(setShowState({ person, show: series, state: 'paused' }))
  clock.mockReturnValue(Date.parse('2026-11-21T10:00:00Z'))
  first.does(person, { title, change: 'state', state: 'left', at })
  await sync()
  expect(first.list(person)).toContainEqual(
    expect.objectContaining({ state: 'paused' }),
  )
  second.does(person, {
    title,
    change: 'state',
    state: 'left',
    at: '2026-10-03T21:00:00Z',
  })
  await sync()
  await sync()
  expect((await engine.run(showStates({ person }))).output).toMatchObject({
    shows: [{ show: series, state: 'left' }],
  })
})

test.each(['complete', 'listed', 'explicit', 'native'])(
  'incremental %s confirms the deletion of what a read had shown',
  async (evidence) => {
    // The destination has a rating but no watch in its last cached list.
    const native = evidence === 'native'
    const first = new FakeService({
      id: 'simkl',
      numbers: native ? ['simkl', 'imdb'] : ['imdb'],
    }).connect(person, [
      {
        title: native
          ? { kind: 'show', ids: { ...title.ids, simkl: '501' } }
          : title,
        change: 'rated',
        rating: 7,
        at,
      },
    ])
    const second = new FakeService({ id: 'trakt' }).connect(person, [
      episode(1),
    ])
    let delta: Partial<ServiceRead> = {}
    const quiet: LiveService = {
      ...asLiveService(first),
      read: (slug, cursor) =>
        cursor === null
          ? first.read!(slug, cursor)
          : Effect.succeed({ whole: false, changes: [], cursor, ...delta }),
    }
    const engine = makeEngine(useFixture().vars, { services: [quiet, second] })
    engines.push(engine)
    const sync = async () =>
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
    await sync()
    const unrelated: ServiceTitle = { kind: 'show', ids: { imdb: 'tt9050703' } }
    delta = {
      complete: [unrelated],
      listed: [native ? '501' : 'tt9050701'],
      changes: [{ change: 'unwatched', title: episode(2).title }],
    }
    await sync()
    expect(second.list(person)).toContainEqual(episode(1))
    // One the service never told of is no removal of hers (#5177).
    delta = {
      changes: [
        {
          ...episode(1),
          title: { ...episode(1).title, ids: { ...title.ids, simkl: '501' } },
        },
      ],
    }
    await sync()
    first.does(person, { change: 'unwatched', title: episode(1).title })
    delta =
      evidence === 'listed' || native
        ? { listed: [native ? '502' : 'tt9050703'] }
        : evidence === 'complete'
          ? { complete: [title] }
          : { changes: [{ change: 'unwatched', title: episode(1).title }] }
    await sync()
    delta = {}
    await sync()
    await sync()
    expect(second.list(person)).not.toContainEqual(episode(1))
    expect(
      second.written
        .flatMap((batch) => batch.changes)
        .filter((change) => change.change === 'unwatched'),
    ).toEqual([{ change: 'unwatched', title: episode(1).title }])
    expect(first.written).toHaveLength(1)
    expect(
      besidesState(second.list(person)).map((item) => item.change),
    ).toEqual(evidence === 'explicit' ? ['rated'] : [])
  },
)

test.each([
  ['10', '11', 'left'],
  ['11', '10', 'paused'],
  ['10', '10', 'paused'],
])(
  'after agreement, compare the Finder pause at %s with Kitsu leaving at %s, independently of the noon sync',
  async (localHour, remoteHour, expected) => {
    const { second, engine, sync } = useServices()
    const hour = (h: string) => '2026-11-20T' + h + ':00:00Z'
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(hour('09')))
    second.does(person, {
      title,
      change: 'state',
      state: 'watching',
      at: hour('08'),
    })
    await sync()
    clock.mockReturnValue(Date.parse(hour(localHour)))
    await engine.run(
      setShowState({ person, show: 'tt9050701', state: 'paused' }),
    )
    second.does(person, {
      title,
      change: 'state',
      state: 'left',
      at: hour(remoteHour),
    })
    clock.mockReturnValue(Date.parse(hour('12')))
    await sync()
    await sync()
    expect((await engine.run(showStates({ person }))).output).toMatchObject({
      shows: [{ show: 'tt9050701', state: expected }],
    })
    expect(second.list(person)).toContainEqual(
      expect.objectContaining({ state: expected }),
    )
  },
)

test('a local rating dated before a remote change cannot win from the time of the next sync', async () => {
  const { second, engine, sync } = useServices()
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.parse('2026-11-18T08:00:00Z'))
  second.does(person, {
    title,
    change: 'rated',
    rating: 3,
    at: '2026-11-18T07:00:00Z',
  })
  await sync()
  clock.mockReturnValue(Date.parse('2026-11-20T10:00:00Z'))
  await engine.run(
    personRate({ person, ratings: [{ film: 'tt9050701', rating: 7 }] }),
  )
  second.does(person, {
    title,
    change: 'rated',
    rating: 9,
    at: '2026-11-21T11:00:00Z',
  })
  clock.mockReturnValue(Date.parse('2026-11-21T12:00:00Z'))
  await sync()
  await sync()
  expect(second.list(person)).toContainEqual(
    expect.objectContaining({ rating: 9 }),
  )
  expect(
    (await engine.run(personRatingsOf({ person, films: ['tt9050701'] })))
      .output,
  ).toEqual({ tt9050701: 9 })
})

test.each([null, at])(
  'after a confirmed deletion a new watch dated %s wins, but a stale incremental list never restores it',
  async (watchedAt) => {
    const clock = vi
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-11-20T10:00:00Z'))
    const first = new FakeService({ id: 'simkl' }).connect(person, [episode(1)])
    const second = new FakeService({ id: 'trakt' }).connect(person, [
      episode(1),
    ])
    let silent = false
    const quiet: LiveService = {
      ...asLiveService(first),
      read: (slug, cursor) =>
        silent && cursor !== null
          ? Effect.succeed({ whole: false, changes: [], cursor })
          : first.read!(slug, cursor),
    }
    const engine = makeEngine(useFixture().vars, { services: [quiet, second] })
    engines.push(engine)
    const sync = async () =>
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
    await sync()
    const removal: ServiceChange = {
      title: episode(1).title,
      change: 'unwatched',
    }
    second.does(person, removal)
    await sync()
    silent = true
    clock.mockReturnValue(Date.parse('2026-11-20T11:00:00Z'))
    await sync()
    await sync()
    expect(besidesState(second.list(person))).toEqual([])
    expect(
      besidesState(second.written.flatMap(({ changes }) => changes)),
    ).toEqual([])
    silent = false
    await sync()
    const restored: ServiceChange = {
      title: episode(1).title,
      change: 'watched',
      at: watchedAt,
    }
    first.does(person, restored)
    clock.mockReturnValue(Date.parse('2026-11-20T12:00:00Z'))
    await sync()
    await sync()
    await sync()
    expect(first.written.flatMap((batch) => batch.changes)).toEqual([removal])
    expect(
      besidesState(second.written.flatMap(({ changes }) => changes)),
    ).toEqual([restored])
    for (const service of [first, second])
      expect(besidesState(service.list(person))).toEqual([restored])
  },
)

test.each([
  ['single', true],
  ['combined', true],
  ['single', false],
  ['combined', false],
] as const)(
  '%s sync rechecks cooldown during lease acquisition and releases it (Retry-After %s)',
  async (mode, asked) => {
    const fake = new FakeService({ id: 'trakt' }).connect(person, [episode(1)])
    const { connection } = fake
    const now = Date.parse(at)
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const record = {
      cursor: null,
      syncedAt: null,
      triedAt: now,
      waitUntil: asked ? now + 60_000 : null,
      failure: asked ? 'HTTP 429' : null,
    }
    const startSync = vi.fn<NonNullable<typeof connection.startSync>>(
      connection.startSync!,
    )
    startSync.mockImplementationOnce(async (slug, ms) => {
      await connection.keepSync!(slug, record)
      return connection.startSync!(slug, ms)
    })
    const read = vi.fn<NonNullable<typeof fake.read>>(fake.read!)
    const end = vi.fn<NonNullable<typeof connection.endSync>>(
      connection.endSync!,
    )
    const service: LiveService = {
      ...asLiveService(fake),
      read,
      connection: { ...connection, startSync, endSync: end },
    }
    const engine = makeEngine(useFixture().vars, { services: [service] })
    engines.push(engine)
    const run = () =>
      mode === 'single'
        ? engine.run(syncService({ person, service: 'trakt', asked }))
        : engine.run(syncServices({ person, asked }))
    const result = await run()
    expect(result.exitCode).toBe(0)
    expect(read).not.toHaveBeenCalled()
    expect(fake.written).toEqual([])
    expect(end).toHaveBeenCalledTimes(1)
    expect(await connection.lastSync!(person)).toEqual(record)
    await connection.keepSync!(person, {
      ...record,
      waitUntil: null,
      triedAt: null,
    })
    await run()
    expect(read).toHaveBeenCalledTimes(1)
  },
)

test.each([true, false])(
  'diary ratings keep older scores during sync and removal (newest first %s)',
  async (newestFirst) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at))
    const fixture = useFixture()
    const film = 'tt9001801'
    const movie = { kind: 'film', ids: { imdb: film } } as const
    const fake = new FakeService({ id: 'trakt', sinceCursor: false }).connect(
      person,
    )
    const engine = makeEngine(fixture.vars, { services: [fake] })
    engines.push(engine)
    const dates = ['2026-09-01', '2026-10-01']
    for (const day of newestFirst ? dates.toReversed() : dates)
      await fixture.ok(
        personSeen({
          person,
          film,
          date: day,
          watched: day,
          rating: day === dates[0] ? '4/10' : '8/10',
          text: day,
        }),
      )
    const sync = async () => {
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
    }
    const diary = async () =>
      (await fixture.ok(history({ person, viewer: person }))).items
        .filter((item) => item.film === film && item.text)
        .map((item) => [item.text, item.rating])
    await sync()
    expect(fake.list(person)).toContainEqual(
      expect.objectContaining({ change: 'rated', rating: 8 }),
    )
    await sync()
    fake.does(person, { change: 'rated', title: movie, rating: 9, at })
    await sync()
    expect(await diary()).toEqual([
      [dates[1], 9],
      [dates[0], 4],
    ])
    fake.does(person, { change: 'unrated', title: movie })
    await sync()
    await engine.run(reloadData)
    await sync()
    expect(await diary()).toEqual([
      [dates[1], null],
      [dates[0], 4],
    ])
    expect(fake.list(person).some((item) => item.change === 'rated')).toBe(
      false,
    )
    const later = '2026-10-03T21:00:00Z'
    clock.mockReturnValue(Date.parse(later))
    fake.does(person, { change: 'rated', title: movie, rating: 7, at: later })
    await sync()
    await engine.run(reloadData)
    await sync()
    expect(await diary()).toEqual([
      [dates[1], 7],
      [dates[0], 4],
    ])
    fake.does(person, { change: 'unrated', title: movie })
    await sync()
    await engine.run(reloadData)
    await sync()
    expect(await diary()).toEqual([
      [dates[1], null],
      [dates[0], 4],
    ])
    expect(
      fake.written.flatMap((batch) =>
        batch.changes.flatMap((item) =>
          item.change === 'rated' ? [item.rating] : [],
        ),
      ),
    ).toEqual([8])
  },
)

test.each(['trakt', 'simkl'])(
  'split automatic leases retain both confirmations when %s finishes first',
  async (winner) => {
    const held = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const accounts = (['trakt', 'simkl'] as const).map((id) => {
      const fake = new FakeService({ id }).connect(person)
      const { connection } = fake
      const writing = Promise.withResolvers<void>()
      const finish = Promise.withResolvers<void>()
      const endSync = vi.fn<NonNullable<typeof connection.endSync>>(
        connection.endSync!,
      )
      const delta = vi.fn<(cursor: string) => Effect.Effect<ServiceRead>>(
        (cursor) => Effect.succeed({ changes: [], cursor, whole: false }),
      )
      let triedAt = 0
      const service: LiveService = {
        ...asLiveService(fake),
        connection: {
          ...connection,
          endSync,
          lastSync: async (slug, lease) => {
            const record = await connection.lastSync!(slug, lease)
            return lease
              ? record
              : {
                  cursor: null,
                  syncedAt: null,
                  failure: null,
                  ...record,
                  triedAt,
                }
          },
          startSync: async (slug, ms, cutoff) => {
            const lease = await connection.startSync!(slug, ms, cutoff)
            if (lease) {
              triedAt = Date.now()
              if (id === 'trakt') {
                held.resolve()
                await resume.promise
              }
            }
            return lease
          },
        },
        read: (slug, cursor) =>
          cursor === null ? fake.read!(slug, cursor) : delta(cursor),
        write: (...args) =>
          Effect.promise(() => {
            writing.resolve()
            return finish.promise
          }).pipe(Effect.andThen(() => fake.write(...args))),
      }
      return { service, fake, writing, finish, endSync, delta }
    })
    const { vars } = useFixture()
    const make = () =>
      makeEngine(vars, { services: accounts.map((a) => a.service) })
    const a = make()
    const b = make()
    engines.push(a, b)
    await a.run(
      markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050712'] }),
    )
    const run = async (engine: Engine, asked = false) =>
      expect((await engine.run(syncServices({ person, asked }))).exitCode).toBe(
        0,
      )
    const first = run(a)
    await held.promise
    const second = run(b)
    await accounts[1]!.writing.promise
    resume.resolve()
    await accounts[0]!.writing.promise
    for (const id of [winner, winner === 'trakt' ? 'simkl' : 'trakt']) {
      const account = accounts.find((a) => a.service.id === id)!
      account.finish.resolve()
      await (id === 'trakt' ? first : second)
      expect(account.endSync).toHaveBeenCalledOnce()
      expect(account.fake.written).toHaveLength(1)
    }
    await run(a, true)
    for (const { fake, endSync, delta } of accounts) {
      expect(delta).toHaveBeenCalledOnce()
      expect(endSync).toHaveBeenCalledTimes(2)
      expect(fake.written).toHaveLength(1)
    }
  },
)

test.each(['trakt', 'simkl'])(
  'a split read preserves a concurrent episode and rating when %s finishes first',
  async (winner) => {
    const { vars } = useFixture()
    const accounts = (['trakt', 'simkl'] as const).map((id) => {
      // Both keep the Nota of an episode, which Simkl itself does not.
      const fake = new FakeService({ id, oneEntry: false }).connect(person)
      const gate = {
        reading: Promise.withResolvers<void>(),
        resume: Promise.withResolvers<void>(),
      }
      const service: LiveService = {
        ...asLiveService(fake),
        read: (slug, cursor) =>
          Effect.promise(() => {
            gate.reading.resolve()
            return gate.resume.promise
          }).pipe(Effect.andThen(() => fake.read!(slug, cursor))),
      }
      const engine = makeEngine(vars, { services: [service] })
      engines.push(engine)
      return { fake, engine, gate }
    })
    const [trakt, simkl] = [accounts[0]!, accounts[1]!]
    const sync = async (engine: Engine, asked = false) =>
      expect((await engine.run(syncServices({ person, asked }))).exitCode).toBe(
        0,
      )
    const rating: ServiceChange = {
      change: 'rated',
      title: episode(1).title,
      rating: 8,
      at,
    }
    trakt.fake.does(person, episode(1), rating)
    await simkl.fake.connection.keepSync!(person, {
      cursor: '0',
      syncedAt: 1,
      triedAt: 1,
      failure: null,
    })
    const split = async () => {
      for (const { fake, gate } of accounts) {
        gate.reading = Promise.withResolvers<void>()
        gate.resume = Promise.withResolvers<void>()
        const previous = await fake.connection.lastSync!(person)
        if (previous)
          await fake.connection.keepSync!(person, { ...previous, triedAt: 1 })
      }
      const runs = accounts.map((account) => ({
        ...account,
        done: sync(account.engine),
      }))
      await Promise.all(runs.map((a) => a.gate.reading.promise))
      for (const run of winner === 'trakt' ? runs : runs.toReversed()) {
        run.gate.resume.resolve()
        await run.done
      }
    }
    await split()
    const both = makeEngine(vars, { services: accounts.map((a) => a.fake) })
    engines.push(both)
    await sync(both, true)
    for (const { fake } of accounts) {
      expect(fake.list(person)).toContainEqual(
        expect.objectContaining({ change: 'watched', title: episode(1).title }),
      )
      expect(fake.list(person)).toContainEqual(
        expect.objectContaining({ change: 'rated', rating: 8 }),
      )
    }
    expect(trakt.fake.written).toHaveLength(0)
    expect(
      (await both.run(unmarkEpisodes({ person, episodes: ['tt9050711'] })))
        .exitCode,
    ).toBe(0)
    await sync(both, true)
    for (const { fake } of accounts)
      expect(fake.list(person)).toEqual([
        expect.objectContaining({ change: 'rated', rating: 8 }),
      ])

    await sync(both, true)
    trakt.fake.does(person, { change: 'unrated', title: episode(1).title })
    await split()
    await sync(both, true)
    for (const { fake } of accounts) expect(fake.list(person)).toEqual([])
  },
)

test.each([
  ['unrated', true],
  ['unwatched', true],
  ['watched', true],
  ['unrated', false],
  ['unwatched', false],
  ['watched', false],
] as const)(
  'a delayed %s write never undoes the newer Finder edit another account reconciled (answered %s)',
  async (sent, answered) => {
    const { vars } = useFixture()
    const film = 'tt9001801'
    const movie = { kind: 'film', ids: { imdb: film } } as const
    const rated: ServiceChange = {
      change: 'rated',
      title: movie,
      rating: 8,
      at,
    }
    const existing =
      sent === 'unrated' ? [rated] : sent === 'unwatched' ? [episode(1)] : []
    const trakt = new FakeService({ id: 'trakt', sinceCursor: false }).connect(
      person,
      existing,
    )
    const simkl = new FakeService({ id: 'simkl' }).connect(person, existing)
    const writing = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    let gated = false
    const slow: LiveService = {
      ...asLiveService(trakt),
      write: (...args) => {
        if (!gated) return trakt.write(...args)
        gated = false
        return Effect.promise(() => {
          writing.resolve()
          return finish.promise
        }).pipe(
          Effect.andThen(() => trakt.write(...args)),
          Effect.filterOrFail(
            () => answered,
            () => new SourceFailure({ reason: 'timeout', transient: true }),
          ),
        )
      },
    }
    const make = (...services: LiveService[]) => {
      const engine = makeEngine(vars, { services })
      engines.push(engine)
      return engine
    }
    const [a, b, both] = [make(slow), make(simkl), make(slow, simkl)]
    const ok = async (done: Promise<{ readonly exitCode: number }>) =>
      expect((await done).exitCode).toBe(0)
    const sync = (engine: Engine) =>
      ok(engine.run(syncServices({ person, asked: true })))
    const mark = () =>
      ok(
        b.run(
          markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
        ),
      )
    const unmark = () =>
      ok(b.run(unmarkEpisodes({ person, episodes: ['tt9050711'] })))
    await sync(both)
    await sync(both)
    if (sent === 'unrated') {
      simkl.does(person, { change: 'unrated', title: movie })
      await sync(b)
    } else await (sent === 'unwatched' ? unmark() : mark())
    gated = true
    const delayed = sync(a)
    await writing.promise
    if (sent === 'unrated')
      await ok(b.run(personRate({ person, ratings: [{ film, rating: 9 }] })))
    else await (sent === 'unwatched' ? mark() : unmark())
    await sync(b)
    finish.resolve()
    await delayed
    await sync(both)
    await sync(both)
    for (const service of [trakt, simkl])
      expect(
        besidesState(service.list(person))
          .map((item) => (item.change === 'rated' ? item.rating : item.change))
          .toSorted((a, b) => String(a).localeCompare(String(b))),
      ).toEqual(
        sent === 'unrated'
          ? // A Nota given in the Finder also makes the film seen.
            [9, 'watched']
          : sent === 'unwatched'
            ? ['watched']
            : [],
      )
    expect(
      (await b.run(personRatingsOf({ person, films: [film] }))).output,
    ).toEqual(sent === 'unrated' ? { [film]: 9 } : {})
    const count = trakt.written.length + simkl.written.length
    await sync(both)
    expect(trakt.written.length + simkl.written.length).toBe(count)
  },
)

test.each([
  ['each landed', [true, true]],
  ['only the first landed', [true, false]],
  ['only the last landed', [false, true]],
  ['none landed', [false, false]],
] as const)(
  'two sends without an answer (%s) leave the Finder edit alone, and a later edit on the service still wins',
  async (_name, landed) => {
    const trakt = new FakeService({ id: 'trakt', sinceCursor: false }).connect(
      person,
      [episode(1), { change: 'rated', title, rating: 8, at }],
    )
    const lost = [...landed]
    const service: LiveService = {
      ...asLiveService(trakt),
      write: (...args) => {
        const lands = lost.shift()
        if (lands === undefined) return trakt.write(...args)
        return (lands ? Effect.asVoid(trakt.write(...args)) : Effect.void).pipe(
          Effect.andThen(
            Effect.fail(
              new SourceFailure({ reason: 'timeout', transient: true }),
            ),
          ),
        )
      },
    }
    lost.length = 0
    const engine = makeEngine(useFixture().vars, { services: [service] })
    engines.push(engine)
    const sync = async () =>
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
    const ratings = () =>
      trakt
        .list(person)
        .flatMap((item) => (item.change === 'rated' ? [item.rating] : []))
    const rate = (rating: number) =>
      engine.run(
        personRate({ person, ratings: [{ film: title.ids.imdb!, rating }] }),
      )
    await sync()
    await sync()
    lost.push(...landed)
    for (const rating of [9, 7]) {
      await rate(rating)
      await sync()
    }
    expect(lost).toEqual([])
    await rate(6)
    await sync()
    await sync()
    expect(ratings()).toEqual([6])
    expect(
      (await engine.run(personRatingsOf({ person, films: [title.ids.imdb!] })))
        .output,
    ).toEqual({ [title.ids.imdb!]: 6 })
    // The attempts are settled: a value one of them sent is hers again.
    trakt.does(person, {
      change: 'rated',
      title,
      rating: 9,
      at: '2027-01-02T21:00:00Z',
    })
    await sync()
    expect(ratings()).toEqual([9])
    expect(
      (await engine.run(personRatingsOf({ person, films: [title.ids.imdb!] })))
        .output,
    ).toEqual({ [title.ids.imdb!]: 9 })
    trakt.does(person, { change: 'unwatched', title: episode(1).title })
    await sync()
    await engine.run(
      markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
    )
    await sync()
    await sync()
    expect(
      trakt.list(person).filter((item) => item.change === 'watched'),
    ).toContainEqual(expect.objectContaining({ title: episode(1).title }))
  },
)

const LATER = '2027-01-02T21:00:00Z'
const again = {
  change: 'watched',
  title: { ...title, kind: 'episode', season: 1, number: 1 },
  at: LATER,
} satisfies ServiceChange

test.each(
  [false, true].flatMap((sinceCursor) =>
    [false, true].flatMap((synced) =>
      (['watched', 'watched long ago', 'rated', 'rated back'] as const).map(
        (edit) => ({
          sinceCursor,
          synced,
          edit,
        }),
      ),
    ),
  ),
)(
  'a refused send never hides a later $edit on the service (cursor $sinceCursor, second edit sent $synced)',
  async ({ sinceCursor, synced, edit }) => {
    const watching = edit.startsWith('watched')
    const rated = (rating: number, when: string): ServiceChange => ({
      change: 'rated',
      title,
      rating,
      at: when,
    })
    const fake = new FakeService({ id: 'simkl', sinceCursor }).connect(
      person,
      watching ? [] : [rated(8, at)],
    )
    let refusing = false
    const { vars } = useFixture()
    const engine = makeEngine(vars, {
      services: [
        {
          ...asLiveService(fake),
          write: (...args) =>
            refusing
              ? Effect.fail(
                  new SourceFailure({ reason: 'HTTP 503', transient: false }),
                )
              : fake.write(...args),
        },
      ],
    })
    // Two Notas of the same day in her diary have no order.
    const nextDay = makeEngine({ ...vars, FILMES_HOJE: '2026-11-21' })
    engines.push(engine, nextDay)
    const sync = async () =>
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
    const rate = (on: Engine, rating: number) =>
      on.run(personRate({ person, ratings: [{ film: 'tt9050701', rating }] }))
    const episodes = ['tt9050711']
    await sync()
    await sync()
    refusing = true
    await (watching
      ? engine.run(
          markEpisodes({
            person,
            show: 'tt9050701',
            episodes,
            date: '2026-11-19',
          }),
        )
      : rate(engine, 9))
    await sync()
    await (watching
      ? engine.run(unmarkEpisodes({ person, episodes }))
      : rate(nextDay, 6))
    // A viewing day alone cannot order it against a removal of the same run.
    if (synced || edit === 'watched long ago') await sync()
    refusing = false
    const hers = watching
      ? { ...episode(1), at: edit === 'watched' ? LATER : at }
      : rated(edit === 'rated' ? 9 : 8, LATER)
    fake.does(person, hers)
    for (let run = 0; run < 3; run++) await sync()
    expect(
      fake.list(person).filter(({ change }) => change === hers.change),
    ).toEqual([hers])
    const episodesSeen = (await engine.run(episodeHistory(person))).output
    expect(JSON.stringify(episodesSeen).includes('tt9050711')).toBe(watching)
    expect(
      (await engine.run(personRatingsOf({ person, films: ['tt9050701'] })))
        .output,
    ).toEqual(watching ? {} : { tt9050701: edit === 'rated' ? 9 : 8 })
  },
)

const useDated = (
  { vars, docs }: ReturnType<typeof useFixture>,
  id: 'trakt' | 'simkl',
  sinceCursor: boolean,
) => {
  const fake = new FakeService({ id, sinceCursor })
  const sending = { mode: 'taken' as 'taken' | 'refused' | 'lost' }
  const service: LiveService = {
    ...asLiveService(fake),
    // Trakt lists every viewing, the newest first.
    read: (...args) =>
      fake.read!(...args).pipe(
        Effect.map((read) =>
          read && read !== ACCESS_REVOKED && read.whole
            ? { ...read, changes: read.changes.toReversed() }
            : read,
        ),
      ),
    write: (slug, changes, ...rest) => {
      const { mode } = sending
      // A day goes to Trakt as its noon in UTC.
      const args = [
        slug,
        changes.map((change) =>
          'at' in change && change.at?.length === 10
            ? { ...change, at: change.at + 'T12:00:00Z' }
            : change,
        ),
        ...rest,
      ] as const
      return mode === 'taken'
        ? fake.write(...args)
        : (mode === 'lost'
            ? Effect.asVoid(fake.write(...args))
            : Effect.void
          ).pipe(
            Effect.andThen(
              Effect.fail(
                new SourceFailure({ reason: 'HTTP 503', transient: true }),
              ),
            ),
          )
    },
  }
  const engine = makeEngine(vars, { services: [service] })
  engines.push(engine)
  const ok = async (done: Promise<{ readonly exitCode: number }>) =>
    expect((await done).exitCode).toBe(0)
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  const mark = () =>
    ok(
      engine.run(
        markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
      ),
    )
  const unmark = () =>
    ok(engine.run(unmarkEpisodes({ person, episodes: ['tt9050711'] })))
  const seen = async () =>
    JSON.stringify((await engine.run(episodeHistory(person))).output).includes(
      'tt9050711',
    )
  const watches = () =>
    fake.list(person).filter(({ change }) => change === 'watched')
  return {
    docs,
    fake,
    engine,
    sending,
    ok,
    sync,
    mark,
    unmark,
    seen,
    watches,
  }
}

test.each(
  [false, true].flatMap((sinceCursor) =>
    ['2026-11-20T06:00:00Z', '2026-11-20T15:00:00Z'].map((now) => ({
      sinceCursor,
      now,
    })),
  ),
)(
  'the date the Finder sent is no new Nota when the next send is refused at $now (cursor $sinceCursor)',
  async ({ sinceCursor, now }) => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now))
    const fixture = useFixture()
    const { fake, engine, sending, sync } = useDated(
      fixture,
      'trakt',
      sinceCursor,
    )
    fake.connect(person)
    const film = 'tt9001801'
    await sync()
    const { ok } = fixture
    const day = '2026-11-20'
    await ok(personRate({ person, ratings: [{ film, rating: 8 }] }))
    using db = new DatabaseSync(fixture.database, { readOnly: true })
    const id = String(
      db
        .prepare('SELECT fato_id FROM notas WHERE pessoa = ? AND filme_id = ?')
        .get(person, film)?.['fato_id'],
    )
    await sync()
    sending.mode = 'refused'
    await ok(
      personEdit({
        person,
        kind: 'seen',
        id,
        watched: day,
        rating: '9/10',
      }),
    )
    await sync()
    sending.mode = 'taken'
    await sync()
    expect(
      (await engine.run(personRatingsOf({ person, films: [film] }))).output,
    ).toEqual({ [film]: 9 })
  },
)

test.each(
  [false, true].flatMap((sinceCursor) =>
    (['refused', 'lost', 'taken', 'taken and read'] as const).map((answer) => ({
      sinceCursor,
      answer,
    })),
  ),
)(
  'an episode watched again after its removal was $answer stays in both places (cursor $sinceCursor)',
  async ({ sinceCursor, answer }) => {
    const { fake, sending, sync, unmark, seen, watches } = useDated(
      useFixture(),
      'trakt',
      sinceCursor,
    )
    fake.connect(person, [episode(1)])
    await sync()
    await sync()
    expect(await seen()).toBe(true)
    await unmark()
    sending.mode = answer === 'taken and read' ? 'taken' : answer
    await sync()
    sending.mode = 'taken'
    if (answer === 'taken and read') await sync()
    fake.does(person, again)
    for (let run = 0; run < 3; run++) await sync()
    expect(watches()).toContainEqual(again)
    expect(await seen()).toBe(true)
    const { length } = fake.written
    await sync()
    expect(fake.written).toHaveLength(length)
  },
)

test('a Nota put back on the service wins even when a single read saw it first', async () => {
  const { fake, engine, ok, sync } = useDated(useFixture(), 'simkl', true)
  const rated = (rating: number, when: string): ServiceChange => ({
    change: 'rated',
    title,
    rating,
    at: when,
  })
  fake.connect(person, [rated(8, at)])
  await sync()
  await ok(
    engine.run(
      personRate({ person, ratings: [{ film: 'tt9050701', rating: 9 }] }),
    ),
  )
  await sync()
  fake.does(person, rated(8, LATER))
  await ok(engine.run(syncService({ person, service: 'simkl', asked: true })))
  await sync()
  await sync()
  expect(fake.list(person)).toEqual([rated(8, LATER)])
  expect(
    (await engine.run(personRatingsOf({ person, films: ['tt9050701'] })))
      .output,
  ).toEqual({ tt9050701: 8 })
})

// Trakt without one of its lists: the read says nothing of those titles.
const usePartial = () => {
  const fixture = useFixture()
  const trakt = new FakeService({ id: 'trakt', sinceCursor: false }).connect(
    person,
  )
  const simkl = new FakeService({ id: 'simkl' }).connect(person)
  const partial = { on: false }
  const engine = makeEngine(fixture.vars, {
    services: [
      {
        ...asLiveService(trakt),
        read: (...args) =>
          trakt.read!(...args).pipe(
            Effect.map((read) =>
              partial.on && read && read !== ACCESS_REVOKED
                ? { ...read, changes: [], whole: false }
                : read,
            ),
          ),
      },
      asLiveService(simkl),
    ],
  })
  engines.push(engine)
  const ok = async (done: Promise<{ readonly exitCode: number }>) =>
    expect((await done).exitCode).toBe(0)
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  return { trakt, simkl, partial, engine, ok, sync }
}

test('a list that did not come never brings back a removed episode the service had dated itself', async () => {
  const { trakt, simkl, partial, engine, ok, sync } = usePartial()
  await ok(
    engine.run(
      markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050711'] }),
    ),
  )
  await sync()
  // It dates by the release what came without a date.
  trakt.empties(person)
  trakt.does(person, episode(1))
  await sync()
  await ok(engine.run(unmarkEpisodes({ person, episodes: ['tt9050711'] })))
  await sync()
  partial.on = true
  await sync()
  expect([...trakt.list(person), ...simkl.list(person)]).toEqual([])
  simkl.does(person, again)
  await sync()
  partial.on = false
  await sync()
  await sync()
  for (const service of [trakt, simkl])
    expect(service.list(person)).toEqual([again])
  expect(
    JSON.stringify((await engine.run(episodeHistory(person))).output),
  ).toContain('tt9050711')
})

test('a list that did not come never reverts a newer Finder Nota', async () => {
  const { trakt, partial, engine, ok, sync } = usePartial()
  const rated = (when: string): ServiceChange => ({
    change: 'rated',
    title,
    rating: 8,
    at: when,
  })
  trakt.does(person, rated(at))
  await sync()
  await sync()
  trakt.does(person, rated('2026-11-20T14:00:00Z'))
  await sync()
  const film = 'tt9050701'
  await ok(engine.run(personRate({ person, ratings: [{ film, rating: 9 }] })))
  await sync()
  partial.on = true
  await sync()
  partial.on = false
  await sync()
  expect(
    trakt
      .list(person)
      .flatMap((item) => (item.change === 'rated' ? [item.rating] : [])),
  ).toEqual([9])
  expect(
    (await engine.run(personRatingsOf({ person, films: [film] }))).output,
  ).toEqual({ [film]: 9 })
})

test.each([false, true])(
  'an episode that a Simkl file also has comes back when she watches it again there (cursor %s)',
  async (sinceCursor) => {
    const { fake, engine, ok, sync, unmark, seen, watches } = useDated(
      useFixture(),
      'simkl',
      sinceCursor,
    )
    await ok(
      engine.run(
        importSimkl({
          person,
          original: 'SimklBackup.json',
          content: Buffer.from(
            JSON.stringify({
              movies: [],
              shows: [
                {
                  status: 'watching',
                  show: { ids: { simkl: 501, imdb: 'tt9050701' } },
                  seasons: [
                    { number: 1, episodes: [{ number: 1, watched_at: at }] },
                  ],
                },
              ],
            }),
          ),
          author: { name: 'Teo', email: 'teo@example.org' },
        }),
      ),
    )
    fake.connect(person, [episode(1)])
    await sync()
    await sync()
    expect(await seen()).toBe(true)
    await unmark()
    await sync()
    await sync()
    expect(watches()).toEqual([])
    expect(await seen()).toBe(false)
    fake.does(person, again)
    for (let run = 0; run < 3; run++) await sync()
    expect(watches()).toEqual([again])
    expect(await seen()).toBe(true)
  },
)

// A Simkl file with both episodes.
const withSimklFile = async ({
  engine,
  ok,
  docs,
}: Pick<ReturnType<typeof useDated>, 'engine' | 'ok' | 'docs'>) => {
  const lines = () => {
    const path = `episodes/${person}.md`
    return docs.exists(path) ? docs.read(path).split('\n') : []
  }
  /** The ones she watched: a Nota alone is no watch. */
  const has = () =>
    ['tt9050711', 'tt9050712'].filter((id) =>
      lines().some((line) => line.includes(id) && !line.includes('só nota')),
    )
  const notaOf = (id: string) => {
    const nota = lines()
      .filter((line) => line.includes(id))
      .map((line) => / · nota (\d+)/.exec(line)?.[1])[0]
    return nota === undefined ? undefined : Number(nota)
  }
  const episodes = [1, 2].map((number) => ({ number, watched_at: at }))
  await ok(
    engine.run(
      importSimkl({
        person,
        original: 'SimklBackup.json',
        content: Buffer.from(
          JSON.stringify({
            movies: [],
            shows: [
              {
                status: 'watching',
                show: { ids: { simkl: 501, imdb: 'tt9050701' } },
                seasons: [{ number: 1, episodes }],
              },
            ],
          }),
        ),
        author: { name: 'Teo', email: 'teo@example.org' },
      }),
    ),
  )
  return { has, notaOf }
}

const withFileAndAccount = async (dated: ReturnType<typeof useDated>) => {
  const { has } = await withSimklFile(dated)
  dated.fake.connect(person, [episode(1), episode(2)])
  await dated.sync()
  await dated.sync()
  expect(has()).toEqual(['tt9050711', 'tt9050712'])
  return { ...dated, has }
}

test.each(
  [false, true].flatMap((sinceCursor) =>
    ['the Finder', 'Simkl'].map((where) => ({ sinceCursor, where })),
  ),
)(
  'an episode removed in $where does not come back from a file as she disconnects (cursor $sinceCursor)',
  async ({ sinceCursor, where }) => {
    const { fake, engine, ok, sync, unmark, has } = await withFileAndAccount(
      useDated(useFixture(), 'simkl', sinceCursor),
    )
    if (where === 'Simkl')
      fake.does(person, { change: 'unwatched', title: episode(1).title })
    else await unmark()
    await sync()
    await sync()
    expect(has()).toEqual(['tt9050712'])
    fake.revoke(person)
    await ok(engine.run(forgetService({ person, service: 'simkl' })))
    expect(has()).toEqual(['tt9050712'])
  },
)

test.each([false, true])(
  'episodes unmarked one by one do not come back from a file once the account has none (cursor %s)',
  async (sinceCursor) => {
    const { engine, ok, sync, unmark, has, watches } = await withFileAndAccount(
      useDated(useFixture(), 'simkl', sinceCursor),
    )
    await unmark()
    await sync()
    await ok(engine.run(unmarkEpisodes({ person, episodes: ['tt9050712'] })))
    await sync()
    await ok(engine.run(syncService({ person, service: 'simkl', asked: true })))
    expect(has()).toEqual([])
    await sync()
    await sync()
    expect(has()).toEqual([])
    expect(watches()).toEqual([])
  },
)

// The page reads only the new account, and the sync of all comes after.
test.each(
  [false, true].flatMap((sinceCursor) =>
    (['kitsu', 'myanimelist'] as const).flatMap((id) =>
      // Her Nota alone stays on the line when the watch leaves it.
      [undefined, 8].map((rating) => ({ sinceCursor, id, rating })),
    ),
  ),
)(
  'an episode only the file has is no removal when an account comes without it (cursor $sinceCursor, with $id, Nota $rating)',
  async ({ sinceCursor, id, rating }) => {
    const { vars, docs } = useFixture()
    const fake = new FakeService({ id: 'simkl', sinceCursor })
    const other = new FakeService({
      id,
      sinceCursor,
      writeOnly: id === 'myanimelist',
    }).connect(person)
    const engine = makeEngine(vars, {
      services: [asLiveService(fake), asLiveService(other)],
    })
    engines.push(engine)
    const ok = async (done: Promise<{ readonly exitCode: number }>) =>
      expect((await done).exitCode).toBe(0)
    const sync = () => ok(engine.run(syncServices({ person, asked: true })))
    const one = { person, show: 'tt9050701', episodes: ['tt9050711'] }
    await ok(engine.run(markEpisodes(one)))
    if (rating) await ok(engine.run(markEpisodes({ ...one, rating })))
    await ok(engine.run(unmarkEpisodes(one)))
    const { has, notaOf } = await withSimklFile({ engine, ok, docs })
    const both = ['tt9050711', 'tt9050712']
    await sync()
    fake.connect(person, [episode(2)])
    await ok(engine.run(syncService({ person, service: 'simkl', asked: true })))
    expect(has()).toEqual(['tt9050712'])
    expect(notaOf('tt9050711')).toBe(rating)
    for (let run = 0; run < 3; run++) await sync()
    // Watched in one place is watched in all: the account gets it.
    expect(
      fake.list(person).filter(({ change }) => change === 'watched'),
    ).toHaveLength(2)
    expect(has()).toEqual(both)
    expect(
      other.written
        .flatMap(({ changes }) => changes)
        .filter(({ change }) => change === 'unwatched'),
    ).toEqual([])
    fake.revoke(person)
    await ok(engine.run(forgetService({ person, service: 'simkl' })))
    expect(has()).toEqual(both)
    expect(notaOf('tt9050711')).toBe(rating)
  },
)

test('an episode only a file has, unmarked during the first read of an account, does not come back or go there', async () => {
  const { vars, docs } = useFixture()
  const fake = new FakeService({ id: 'simkl' })
  const during: (() => Promise<unknown>)[] = []
  const live = asLiveService(fake)
  const engine = makeEngine(vars, {
    services: [
      {
        ...live,
        read: (...args) =>
          Effect.andThen(
            Effect.promise(async () => during.pop()?.()),
            live.read!(...args),
          ),
      },
    ],
  })
  engines.push(engine)
  const ok = async (done: Promise<{ readonly exitCode: number }>) =>
    expect((await done).exitCode).toBe(0)
  const { has } = await withSimklFile({ engine, ok, docs })
  fake.connect(person, [episode(2)])
  during.push(() =>
    ok(engine.run(unmarkEpisodes({ person, episodes: ['tt9050711'] }))),
  )
  for (let run = 0; run < 3; run++) {
    await ok(engine.run(syncServices({ person, asked: true })))
    expect(has()).toEqual(['tt9050712'])
    expect(fake.list(person)).toEqual([episode(2)])
  }
})
