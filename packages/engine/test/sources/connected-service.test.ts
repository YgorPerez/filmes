// The seam of the connected services (#4193): Trakt behind the interface every service has, from recordings and never the
// network; the fake one the sync's tests use; what an engine without a service says; and what a failure leaves in the log.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  LiveServices,
  makeEngine,
  type Outcome,
  sendAllToTrakt,
  type ServiceAccess,
  type ServiceChange,
  type ServiceConnection,
  type ServiceTitle,
  syncTrakt,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { tempFolder } from '../temp-folder.ts'
import { FakeService } from './fake-service.ts'
import { traktPage } from './trakt-paging.ts'

const TOKEN = 'secret-token'

const traktOf = (token: ServiceAccess): ServiceConnection => ({
  clientId: 'fixture',
  accessToken: async () => token,
})

const RECORDED = join(ROOT, 'tests/fixture/gravacoes')

/** An engine whose sources answer from `recordings`, or, without them, from
 * the `fetch` the test stubs. */
const engineWith = (
  fixture: Fixture,
  options: Parameters<typeof makeEngine>[1],
  recordings: string | null = RECORDED,
) => {
  const { FILMES_GRAVACOES: _, ...vars } = fixture.vars
  const engine = makeEngine(
    { ...vars, ...(recordings !== null && { FILMES_GRAVACOES: recordings }) },
    options,
  )
  cleanups.push(() => engine.dispose())
  return engine
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const clean of cleanups.splice(0)) await clean()
})

const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
  const done = await running
  if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
  return done.output
}

const only = Effect.map(LiveServices, ([service]) => service!)
const read = (person: string, cursor: string | null = null) =>
  Effect.flatMap(only, (service) => service.read!(person, cursor))
const write = (person: string, changes: readonly ServiceChange[]) =>
  Effect.flatMap(only, (service) => service.write(person, changes))

const film = (imdb: string): ServiceTitle => ({ kind: 'film', ids: { imdb } })
const episode = (imdb: string): ServiceTitle => ({
  kind: 'episode',
  ids: { imdb },
})

test('Trakt gives her whole list, each title by its own numbers', async () => {
  const engine = engineWith(useFixture(), { trakt: traktOf(TOKEN) })
  const farol = { kind: 'film', ids: { imdb: 'tt9000101', tmdb: '9001' } }
  expect(await ok(engine.run(read('teo')))).toEqual({
    changes: [
      {
        change: 'watched',
        title: farol,
        at: '2025-02-03T19:00:00.000Z',
        play: '1111111111',
      },
      {
        change: 'rated',
        title: farol,
        rating: 9,
        at: '2025-02-05T14:00:00.000Z',
      },
      {
        change: 'rated',
        title: { kind: 'film', ids: { tmdb: '9003' } },
        rating: 1,
        at: '2025-04-01T01:45:00.000Z',
      },
    ],
    cursor: null,
    whole: true,
  })
})

/** Recordings of Trakt's answers to exactly these POSTs. */
const posts = (...answers: ReadonlyArray<[string, unknown, unknown]>) => {
  const dir = tempFolder('trakt-seam')
  mkdirSync(join(dir, 'trakt'))
  for (const [kind, body, response] of answers) {
    const hash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex')
      .slice(0, 12)
    writeFileSync(
      join(dir, 'trakt', `post-${kind.replace('/', '-')}-${hash}.json`),
      JSON.stringify({ request: { path: `/sync/${kind}`, body }, response }),
    )
  }
  return dir
}

test('Trakt takes her changes, removals first, and says what it left out', async () => {
  const unknown = { ids: { imdb: 'tt9000199' } }
  const dir = posts(
    [
      'history/remove',
      { movies: [{ ids: { imdb: 'tt9000103' } }] },
      { not_found: { movies: [] } },
    ],
    [
      'history',
      {
        movies: [
          {
            ids: { imdb: 'tt9000101' },
            watched_at: '2026-11-19T12:00:00.000Z',
          },
          { ...unknown, watched_at: 'released' },
        ],
        episodes: [
          {
            ids: { imdb: 'tt9000301' },
            watched_at: '2026-11-19T21:30:00.000Z',
          },
        ],
      },
      { not_found: { movies: [unknown] } },
    ],
    [
      'ratings',
      { episodes: [{ ids: { imdb: 'tt9000301' }, rating: 8 }] },
      { not_found: { episodes: [] } },
    ],
  )
  const engine = engineWith(useFixture(), { trakt: traktOf(TOKEN) }, dir)
  const left: ServiceChange[] = [
    { change: 'watched', title: film('tt9000199'), at: null },
    { change: 'rated', title: film('tt9000199'), rating: 7, at: null },
    // No number Trakt takes, and no place for it.
    { change: 'unrated', title: { kind: 'film', ids: { mal: '1' } } },
    {
      change: 'state',
      title: film('tt9000101'),
      state: 'left',
      at: null,
    },
  ]
  const written = await ok(
    engine.run(
      write('teo', [
        { change: 'watched', title: film('tt9000101'), at: '2026-11-19' },
        ...left,
        {
          change: 'watched',
          title: episode('tt9000301'),
          at: '2026-11-19T21:30:00.000Z',
        },
        { change: 'rated', title: episode('tt9000301'), rating: 8, at: null },
        { change: 'unwatched', title: film('tt9000103') },
      ]),
    ),
  )
  expect(written).toEqual({ leftOut: left })
})

test.each<ServiceAccess>([null, ACCESS_REVOKED])(
  'without her access (%s), Trakt reads and writes nothing',
  async (access) => {
    const engine = engineWith(useFixture(), { trakt: traktOf(access) }, posts())
    expect(await ok(engine.run(read('teo')))).toBe(access)
    const change = { change: 'unrated', title: film('tt9000101') } as const
    expect(await ok(engine.run(write('teo', [change])))).toBe(access)
  },
)

test('the services on are the ones the app gave, Trakt first', async () => {
  const names = Effect.map(LiveServices, (all) => all.map(({ id }) => id))
  const fixture = useFixture()
  expect(await ok(engineWith(fixture, {}).run(names))).toEqual([])
  const both = engineWith(fixture, {
    services: [
      new FakeService({ id: 'simkl' }),
      new FakeService({ id: 'kitsu' }),
    ],
    trakt: traktOf(TOKEN),
  })
  expect(await ok(both.run(names))).toEqual(['trakt', 'simkl', 'kitsu'])
})

test('the fake service keeps a list as a real one does', async () => {
  const fake = new FakeService({
    knows: ({ ids }) => ids.imdb !== 'tt9',
    oneEntry: false,
  })
  const engine = engineWith(useFixture(), { services: [fake] })
  const seen = {
    change: 'watched',
    title: film('tt1'),
    at: '2026-11-19',
  } as const
  const rated = {
    change: 'rated',
    title: film('tt1'),
    rating: 8,
    at: null,
  } as const
  const lost = { ...seen, title: film('tt9') }
  expect(await ok(engine.run(read('teo')))).toBeNull()

  fake.connect('teo', [seen])
  expect(await ok(engine.run(read('teo')))).toEqual({
    changes: [seen],
    cursor: '1',
    whole: true,
  })
  expect(await ok(engine.run(write('teo', [seen, rated, lost])))).toEqual({
    leftOut: [lost],
  })
  // The watch was there: only the Nota is new, and it comes back.
  expect(await ok(engine.run(read('teo', '1')))).toEqual({
    changes: [rated],
    cursor: '2',
    whole: false,
  })
  fake.empties('teo')
  expect(await ok(engine.run(read('teo')))).toMatchObject({ changes: [] })

  fake.down()
  expect((await engine.run(read('teo'))).exitCode).not.toBe(0)
  fake.up()
  fake.revoke('teo')
  expect(await ok(engine.run(read('teo')))).toBe(ACCESS_REVOKED)
  expect(await ok(engine.run(read('teo')))).toBeNull()
})

test('a service the Finder only writes to has no read, and takes what is sent', async () => {
  const mal = new FakeService({ id: 'myanimelist', writeOnly: true })
  mal.connect('teo')
  const engine = engineWith(useFixture(), { services: [mal] })
  const change = {
    change: 'rated',
    title: film('tt1'),
    rating: 8,
    at: null,
  } as const
  expect(await ok(engine.run(Effect.map(only, ({ read }) => read)))).toBeNull()
  expect(await ok(engine.run(write('teo', [change])))).toEqual({ leftOut: [] })
  expect(mal.list('teo')).toEqual([change])
})

test('a failure logs the service and the status, never the token or the answer', async () => {
  const said: string[] = []
  for (const level of ['log', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      said.push(parts.map(String).join(' '))
    })
  let refused = 418
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    init?.method === 'POST' || refused === 418
      ? Response.json({ token: TOKEN }, { status: refused })
      : traktPage(new URL(url), []),
  )
  const fixture = useFixture()
  const engine = engineWith(fixture, { trakt: traktOf(TOKEN) }, null)

  const author = { name: 'Teo', email: 'teo@example.org' }
  expect(await engine.run(syncTrakt({ person: 'teo', author }))).toMatchObject({
    output: { error: { code: 'source_unavailable' } },
  })
  refused = 422
  expect(
    await ok(engine.run(sendAllToTrakt({ person: 'bruno' }))),
  ).toMatchObject({
    failed: true,
  })

  const log = said.join('\n')
  expect(log).toContain('connected service trakt: read failed: HTTP 418')
  expect(log).toContain('connected service trakt: send failed: HTTP 422')
  expect(log).not.toContain(TOKEN)
})
