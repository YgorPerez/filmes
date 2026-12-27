import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { Effect } from 'effect'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  accountShelves,
  childBirthYearSet,
  type Engine,
  type EngineServices,
  Fetch,
  makeEngine,
  refreshReleases,
  type Run,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { measureQueries } from './measure-queries.ts'
import {
  OFFLINE,
  recordFailure,
  RECORDED,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'

// The home's row of shows that open now or soon (#4087, spec #4076). Today is
// 2026-11-20. Estação Norte is a show Vera watches and no list of TMDB's names.

const VILA = 'tt9050701'
const NORTE = 'tt9050703'

const engineOf = (
  fixture: Fixture,
  vars: Record<string, unknown> = RECORDED,
) => {
  const engine = makeEngine({
    ...fixture.vars,
    ...vars,
    FILMES_CACHE: join(fixture.root, 'home-cache.sqlite'),
  })
  onTestFinished(engine.dispose)
  return engine
}

/** An engine whose daily read is done. */
const readyEngine = async (...args: Parameters<typeof engineOf>) => {
  const engine = engineOf(...args)
  expect((await engine.run(refreshReleases)).exitCode).toBe(0)
  return engine
}

const homeOf = async (engine: Engine, person: string) => {
  const outcome = await engine.run(accountShelves(person), { owner: person })
  if (outcome.exitCode !== 0) throw new Error('the home was not read')
  return outcome.output
}

const openings = async (engine: Engine, person: string) =>
  (await homeOf(engine, person)).find((row) => row.slug === 'estreias')

const ids = (row: Awaited<ReturnType<typeof openings>>) =>
  row?.films.map((film) => film.id)

test('the shows that open and the new seasons have a row, apart from the films', async () => {
  const home = await homeOf(await readyEngine(useFixture()), 'bruno')
  // An app from before this row takes the first row of shows for hers.
  expect(home.find(({ films }) => 'kind' in (films[0] ?? {}))?.slug).toBe(
    'series',
  )
  const row = home.find(({ slug }) => slug === 'estreias')
  expect(row).toMatchObject({ key: 'openings', title: 'Estreias de séries' })
  // By popularity; Vila Serena's is its fourth season.
  expect(row?.films).toMatchObject([
    { id: 'tt9408203', kind: 'show' },
    { id: 'tt9408201', kind: 'show' },
    { id: VILA, kind: 'show', newSeason: 4 },
  ])
  expect(row?.films[0]).not.toHaveProperty('newSeason')
  const films = home.find(({ slug }) => slug === 'lancamentos')!.films
  expect(films.length).toBeGreaterThan(0)
  for (const film of films) expect(film).not.toHaveProperty('kind')
})

test('with no show to give, the row is not there', async () => {
  const fixture = useFixture()
  const recordings = recordingsCopy(fixture)
  for (const list of [
    'estreias-tv-populares',
    'estreias-tv-servicos-BR',
    'temporadas-novas-populares',
    'temporadas-novas-servicos-BR',
  ])
    recordFailure(recordings, 'tmdb', list, { motivo: 'HTTP 503' })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  onTestFinished(() => {
    vi.restoreAllMocks()
  })
  const home = await homeOf(
    await readyEngine(fixture, { ...RECORDED, FILMES_GRAVACOES: recordings }),
    'bruno',
  )
  expect(home.map(({ slug }) => slug)).not.toContain('estreias')
  expect(home.map(({ slug }) => slug)).toContain('lancamentos')
})

test('a season of a show she follows leads her row and is in no other', async () => {
  const engine = engineOf(useFixture())
  // Her home does not wait for TMDB about them, and starts the asking.
  await homeOf(engine, 'vera')
  await vi.waitFor(
    async () => expect(ids(await openings(engine, 'vera'))).toContain(NORTE),
    { timeout: 10_000, interval: 50 },
  )
  await vi.waitFor(
    async () =>
      expect(ids(await openings(engine, 'vera'))?.length).toBeGreaterThan(1),
    { timeout: 10_000, interval: 50 },
  )
  const [hers, other, again] = await Promise.all(
    ['vera', 'bruno', 'vera'].map((person) => openings(engine, person)),
  )
  for (const row of [hers, again])
    expect(row?.films[0]).toMatchObject({ id: NORTE, newSeason: 2 })
  expect(ids(other)).not.toContain(NORTE)
  expect(ids(await openings(engine, 'iara'))).not.toContain(NORTE)
})

test('a child has only the shows her age allows, and none with no rating', async () => {
  const fixture = useFixture()
  const engine = await readyEngine(fixture)
  expect(ids(await openings(engine, 'teo'))).toHaveLength(3)
  const born = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(born, { owner: 'bruno' })).exitCode).toBe(0)
  // Of the three, tt9408201 is 12 in Brazil, Vila Serena 16 and the other has
  // no rating.
  expect(ids(await openings(engine, 'teo'))).toEqual(['tt9408201'])
})

/** A TMDB with `count` films and shows that open and `count` shows with a new
 * season, and one more for each show of the Catálogo it is asked about. */
const fakeTmdb = (count: number) => {
  const asked: string[] = []
  const listOf = (from: number, more: object) => ({
    total_pages: 1,
    results: Array.from({ length: count }, (_, i) => ({
      id: from + i,
      popularity: 1000 - i,
      title: `Título ${from + i}`,
      name: `Título ${from + i}`,
      ...more,
    })),
  })
  const answers = (path: string, params: URLSearchParams): unknown => {
    const [, kind, id, part] =
      /^\/3\/(movie|tv)\/(\d+)(?:\/(\w+))?$/.exec(path) ?? []
    if (path === '/3/movie/now_playing')
      return listOf(1_000_000, { release_date: '2026-11-18' })
    if (path === '/3/discover/tv')
      return params.has('air_date.gte')
        ? listOf(3_000_000, { first_air_date: '2019-01-01' })
        : listOf(2_000_000, { first_air_date: '2026-11-18' })
    const found = /^\/3\/find\/tt(\d+)$/.exec(path)
    if (found)
      return { movie_results: [], tv_results: [{ id: Number(found[1]) }] }
    if (part === 'external_ids') return { imdb_id: `tt${id}` }
    if (kind === 'tv' && part === undefined)
      return {
        id: Number(id),
        name: `Título ${id}`,
        seasons: [{ season_number: 2, air_date: '2026-11-18' }],
        external_ids: { imdb_id: `tt${id}` },
      }
    return {}
  }
  const network: typeof globalThis.fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input)
    asked.push(url.pathname)
    return Promise.resolve(
      new Response(JSON.stringify(answers(url.pathname, url.searchParams))),
    )
  }
  return { asked, network }
}

/** `count` shows of the Catálogo, all on Bruno's Watchlist. */
const follow = (fixture: Fixture, count: number) => {
  using db = new DatabaseSync(fixture.database)
  for (let i = 0; i < count; i++) {
    const id = `tt96${String(i).padStart(5, '0')}`
    db.prepare(
      `INSERT INTO filmes (id, titulo, ano, votos, kind, chave_titulo)
       VALUES (?, ?, 2019, 500, 'show', ?)`,
    ).run(id, `Série ${i}`, `serie ${i}`)
    db.prepare(
      `INSERT INTO watchlist VALUES (?, 'bruno', ?, '2026-11-01', 'x')`,
    ).run(`seguida-${i}`, id)
  }
}

test('a warm home asks TMDB nothing, and reads her shows once', async () => {
  const fixture = useFixture()
  follow(fixture, 5)
  const { asked, network } = fakeTmdb(30)
  const engine = engineOf(fixture, {
    ...OFFLINE,
    FILMES_GRAVACOES: undefined,
    FILMES_TMDB_CHAVE: 'k',
  })
  const run = async <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
  ) => {
    const outcome = await engine.run(
      effect.pipe(Effect.provideService(Fetch, network)),
      { owner: 'bruno' },
    )
    if (outcome.exitCode !== 0) throw new Error('not read')
    return outcome.output
  }
  let row: { films: readonly { id: string }[] } | undefined
  const counts = await measureQueries(
    async () => {
      await run(releasesOfTheDay({ viewer: 'bruno' }))
      await run(accountShelves('bruno'))
    },
    async () => {
      asked.length = 0
      const home = await run(accountShelves('bruno'))
      row = home.find(({ slug }) => slug === 'estreias')
    },
  )
  expect(asked).toEqual([])
  expect(row?.films).toHaveLength(24)
  // Hers first, though the others are more popular.
  expect(row?.films[0]?.id).toBe('tt9600000')
  // Who she is and what her data's version is: every row is kept.
  expect(counts.filmesQueries).toBeLessThanOrEqual(1)
  expect(counts.usersQueries).toBeLessThanOrEqual(9)
})
