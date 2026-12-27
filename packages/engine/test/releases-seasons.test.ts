import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { describe, expect, test, vi } from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
  markEpisodes,
  personSeen,
  releases,
  watchlistAdd,
  type Releases,
  type ReleasesRequest,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { measureQueries } from './measure-queries.ts'
import {
  cacheRows,
  OFFLINE,
  recordFailure,
  RECORDED,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'

// The new seasons among the Lançamentos (#4085, spec #4076). Today is
// 2026-11-20: the fourth season of Vila Serena opens on 2026-12-03 and is for
// everyone; the second of Estação Norte, which Vera watches and no list of
// TMDB's names, opened on 2026-11-17.

const VILA = 'tt9050701'
const NORTE = 'tt9050703'
const VALE = 'tt9050702'

const seasonsOf = ({ items }: Releases) =>
  items.flatMap((item) =>
    item.kind === 'season' ? [[item.filmId, item.season]] : [],
  )

const read = (fixture: Fixture, request: ReleasesRequest = {}) =>
  fixture.ok(releasesOfTheDay(request), RECORDED)

/** The recordings with one of them changed. */
const changed = (
  fixture: Fixture,
  key: string,
  change: (answer: Record<string, unknown>) => Record<string, unknown>,
) => {
  const recordings = recordingsCopy(fixture)
  const path = join(recordings, `tmdb/${key}.json`)
  writeFileSync(
    path,
    JSON.stringify(
      change(JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>),
    ),
  )
  return { ...RECORDED, FILMES_GRAVACOES: recordings }
}

const seasons = (...opens: ReadonlyArray<readonly [number, string]>) =>
  opens.map(([season_number, air_date]) => ({ season_number, air_date }))

describe('the new seasons everyone gets', () => {
  test('a popular show gives its season, with its number and service', async () => {
    const { items } = await read(useFixture())
    expect(items.find((item) => item.kind === 'season')).toEqual({
      tmdbId: 9501,
      filmId: VILA,
      kind: 'season',
      season: 4,
      where: expect.objectContaining({ name: 'Globoplay' }),
      title: 'Vila Serena',
      originalTitle: null,
      popularity: 3.2,
      date: '2026-12-03',
      poster: expect.stringContaining('/vIlAsErEnA9501.jpg'),
      predicted: null,
      confidence: null,
      safe: null,
      genres: ['Drama'],
    })
  })

  test('a season goes by Séries, never by Filmes', async () => {
    const fixture = useFixture()
    const kept = async (request: ReleasesRequest) =>
      seasonsOf(await read(fixture, request))
    expect(await kept({ kinds: { include: ['show'] } })).toEqual([[VILA, 4]])
    expect(await kept({ kinds: { include: ['film'] } })).toEqual([])
    expect(await kept({ kinds: { exclude: ['show'] } })).toEqual([])
    expect(await kept({ kinds: { include: ['anime'] } })).toEqual([])
    expect(await kept({ where: [307] })).toEqual([[VILA, 4]])
    expect(await kept({ where: ['cinema'] })).toEqual([])
  })

  test('the first season is no new season, nor one out of the window', async () => {
    const fixture = useFixture()
    for (const opens of [
      seasons([1, '2026-12-03']),
      seasons([4, '2026-10-20']),
      seasons([4, '2027-02-19']),
      seasons([0, '2026-12-03']),
    ])
      expect(
        seasonsOf(
          await fixture.ok(
            releasesOfTheDay({}),
            changed(fixture, 'temporadas-tv-9501', (sheet) => ({
              ...sheet,
              seasons: opens,
            })),
          ),
        ),
      ).toEqual([])
  })

  test('with two in the window, the last to open is listed', async () => {
    const fixture = useFixture()
    const { items } = await fixture.ok(
      releasesOfTheDay({}),
      changed(fixture, 'temporadas-tv-9501', (sheet) => ({
        ...sheet,
        seasons: seasons(
          [4, '2026-10-25'],
          [5, '2026-11-18'],
          [6, '2027-01-20'],
        ),
      })),
    )
    expect(items.filter((item) => item.filmId === VILA)).toMatchObject([
      { season: 5, date: '2026-11-18' },
    ])
  })

  test('a show that premieres in the window is listed once', async () => {
    const fixture = useFixture()
    const vars = changed(fixture, 'estreias-tv-populares', (answer) => ({
      ...answer,
      results: [
        {
          id: 9501,
          name: 'Vila Serena',
          original_name: 'Vila Serena',
          first_air_date: '2026-11-10',
          popularity: 3.2,
          genre_ids: [18],
        },
      ],
    }))
    writeFileSync(
      join(vars.FILMES_GRAVACOES, 'tmdb/externos-tv-9501.json'),
      JSON.stringify({ imdb_id: VILA }),
    )
    const { items } = await fixture.ok(releasesOfTheDay({}), vars)
    expect(items.filter((item) => item.filmId === VILA)).toMatchObject([
      { kind: 'show', date: '2026-11-10' },
    ])
  })

  test('a show the Catálogo lacks gives no season', async () => {
    const fixture = useFixture()
    const { items } = await fixture.ok(
      releasesOfTheDay({}),
      changed(fixture, 'temporadas-tv-9501', (sheet) => ({
        ...sheet,
        external_ids: { imdb_id: 'tt9999999' },
      })),
    )
    expect(items.some((item) => item.kind === 'season')).toBe(false)
  })

  test('TMDB failing on the seasons leaves the rest whole', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    recordFailure(recordings, 'tmdb', 'temporadas-novas-populares', {
      motivo: 'HTTP 503',
    })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { items, warnings } = await fixture.ok(releasesOfTheDay({}), {
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
    })
    expect(items.filter((item) => item.kind !== 'season')).toHaveLength(8)
    expect(warnings).toEqual([])
    expect(JSON.stringify(log.mock.calls)).toContain('HTTP 503')
    vi.restoreAllMocks()
  })
})

describe('the new seasons of the shows she follows', () => {
  test('reach her alone, in the app that also serves the others', async () => {
    const fixture = useFixture()
    const engine = makeEngine({ ...fixture.vars, ...RECORDED })
    const shown = async (
      viewer: string | undefined,
      owner = viewer,
      request: ReleasesRequest = {},
    ) => {
      const outcome = await engine.run(
        releasesOfTheDay({
          ...request,
          ...(viewer !== undefined && { viewer }),
        }),
        owner === undefined ? {} : { owner },
      )
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      return seasonsOf(outcome.output)
    }
    const hers = [
      [VILA, 4],
      [NORTE, 2],
    ]
    try {
      // Before and after hers is computed and kept, whoever asks.
      expect(await shown(undefined)).toEqual([[VILA, 4]])
      expect(await shown('vera')).toEqual(hers)
      expect(await shown('vera')).toEqual(hers)
      expect(await shown('vera', 'vera', { sort: 'date' })).toEqual(
        hers.toReversed(),
      )
      for (const other of ['bruno', undefined])
        for (const sort of ['popularity', 'date'] as const)
          expect(await shown(other, other, { sort })).toEqual([[VILA, 4]])
      // Logged in as Vera, a list with no viewer has nothing of hers either.
      expect(await shown(undefined, 'vera')).toEqual([[VILA, 4]])
      // All at once, none waits for another's.
      const together = await Promise.all(
        ['bruno', 'vera', undefined, 'vera'].map((who) =>
          shown(who, who, { genres: ['Comédia', 'Drama'] }),
        ),
      )
      expect(together).toEqual([[[VILA, 4]], hers, [[VILA, 4]], hers])
    } finally {
      await engine.dispose()
    }
  })

  test('from her Watchlist too, as soon as it is there', async () => {
    const fixture = useFixture()
    expect(seasonsOf(await read(fixture, { viewer: 'bruno' }))).toEqual([
      [VILA, 4],
    ])
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: NORTE, addedBy: 'bruno' }),
    )
    const { items } = await read(fixture, { viewer: 'bruno' })
    expect(items.find((item) => item.filmId === NORTE)).toMatchObject({
      kind: 'season',
      season: 2,
      date: '2026-11-17',
      title: 'Estação Norte',
    })
    expect(
      seasonsOf(await read(fixture, { viewer: 'bruno', onWatchlist: true })),
    ).toEqual([[NORTE, 2]])
  })

  test('one everyone gets is there once', async () => {
    const fixture = useFixture()
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: VILA, addedBy: 'bruno' }),
    )
    expect(seasonsOf(await read(fixture, { viewer: 'bruno' }))).toEqual([
      [VILA, 4],
    ])
  })

  test('the age limit of a child cuts them', async () => {
    expect(
      seasonsOf(
        await read(useFixture(), { viewer: 'vera', maxAgeRating: '10' }),
      ),
    ).not.toContainEqual([NORTE, 2])
  })

  test('TMDB failing on hers leaves the rest whole, and is asked again', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    recordFailure(recordings, 'tmdb', 'temporadas-tv-9503', {
      motivo: 'HTTP 503',
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const engine = makeEngine({
      ...fixture.vars,
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
    })
    const hers = async () => {
      const outcome = await engine.run(releasesOfTheDay({ viewer: 'vera' }))
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      expect(outcome.output.warnings).toEqual([])
      return seasonsOf(outcome.output)
    }
    try {
      expect(await hers()).toEqual([[VILA, 4]])
      unlinkSync(join(recordings, 'tmdb/temporadas-tv-9503.falha.json'))
      expect(await hers()).toHaveLength(2)
    } finally {
      await engine.dispose()
      vi.restoreAllMocks()
    }
  })
})

describe('a new season is seen when she saw that season', () => {
  const AGAIN = ['tt9050741', 'tt9050742']
  const BEFORE = [
    'tt9050711',
    'tt9050712',
    'tt9050713',
    'tt9050714',
    'tt9050715',
  ]

  const useNewSeason = () => {
    const fixture = useFixture()
    using db = new DatabaseSync(fixture.database)
    AGAIN.forEach((id, i) =>
      db
        .prepare('INSERT INTO episodios VALUES (?, ?, 4, ?, ?, 2026, 45)')
        .run(id, VILA, i + 1, `Volta ${i + 1}`),
    )
    return fixture
  }
  const watch = (fixture: Fixture, episodes: string[]) =>
    fixture.ok(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes,
        date: '2026-11-19',
      }),
    )
  const listed = async (fixture: Fixture, seen: 'seen' | 'unseen') =>
    seasonsOf(await read(fixture, { viewer: 'iara', seen }))

  test('not when she saw the show before it, or a part of it', async () => {
    const fixture = useNewSeason()
    await watch(fixture, [...BEFORE, AGAIN[0]!])
    await fixture.ok(personSeen({ person: 'iara', film: VILA }))

    expect(await listed(fixture, 'unseen')).toEqual([[VILA, 4]])
    expect(await listed(fixture, 'seen')).toEqual([])
  })

  test('but when she saw all of its Episódios', async () => {
    const fixture = useNewSeason()
    await watch(fixture, AGAIN)

    expect(await listed(fixture, 'unseen')).toEqual([])
    expect(await listed(fixture, 'seen')).toEqual([[VILA, 4]])
  })
})

describe('what the seasons ask TMDB', () => {
  /** A TMDB that knows every show by its tconst, each with a second season
   * in the window, and none on its lists but `popular`. */
  const fakeTmdb = (popular: ReadonlyArray<number> = []) => {
    const asked: string[] = []
    const answers = (path: string, params: URLSearchParams): unknown => {
      const found = /^\/3\/find\/tt(\d+)$/.exec(path)
      if (found)
        return { movie_results: [], tv_results: [{ id: Number(found[1]) }] }
      if (path === '/3/discover/tv' && params.has('air_date.gte'))
        return {
          total_pages: 1,
          results: params.has('watch_region')
            ? []
            : popular.map((id) => ({ id, first_air_date: '2019-01-01' })),
        }
      const show = /^\/3\/tv\/(\d+)$/.exec(path)
      if (show)
        return {
          id: Number(show[1]),
          name: `Série ${show[1]}`,
          genres: [{ id: 18, name: 'Drama' }],
          seasons: seasons([1, '2019-01-01'], [2, '2026-11-18']),
          external_ids: { imdb_id: `tt${show[1]}` },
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

  const engineOf = (fixture: Fixture, network: typeof globalThis.fetch) => {
    const engine = makeEngine({
      ...fixture.vars,
      ...OFFLINE,
      FILMES_GRAVACOES: undefined,
      FILMES_TMDB_CHAVE: 'k',
    })
    return {
      engine,
      run: async (request: ReleasesRequest) => {
        const outcome = await engine.run(
          releases(request).pipe(Effect.provideService(Fetch, network)),
        )
        if (outcome.exitCode !== 0) throw new Error('the list was not read')
        return outcome.output
      },
    }
  }

  /** `count` shows of the Catálogo on the person's Watchlist. */
  const follow = (fixture: Fixture, person: string, count: number) => {
    using db = new DatabaseSync(fixture.database)
    for (let i = 0; i < count; i++) {
      const id = `tt96${String(i).padStart(5, '0')}`
      db.prepare(
        `INSERT OR IGNORE INTO filmes (id, titulo, ano, votos, kind, chave_titulo)
         VALUES (?, ?, 2019, 500, 'show', ?)`,
      ).run(id, `Série ${i}`, `serie ${i}`)
      db.prepare(
        `INSERT INTO watchlist VALUES (?, ?, ?, '2026-11-01', 'x')`,
      ).run(`seguida-${person}-${i}`, person, id)
    }
  }

  const ofShows = (asked: ReadonlyArray<string>) =>
    asked.filter((path) => /^\/3\/(find|tv)\//.test(path))

  /** Reads until the list has `count` new seasons: each is asked about in the
   * background. */
  const until = (
    run: (request: ReleasesRequest) => Promise<Releases>,
    request: ReleasesRequest,
    count: number,
  ) =>
    vi.waitFor(
      async () => {
        const found = seasonsOf(await run(request))
        expect(found).toHaveLength(count)
        return found
      },
      { timeout: 5000, interval: 20 },
    )

  test('holds no page, is bounded in each read, and goes on in the next until it has all', async () => {
    const fixture = useFixture()
    follow(fixture, 'bruno', 45)
    const { asked, network } = fakeTmdb()
    const { engine, run } = engineOf(fixture, network)
    try {
      await run({})
      await vi.waitFor(() => expect(asked).toHaveLength(6))
      asked.length = 0
      const counts: Array<readonly [number, number]> = []
      // Each show: its id, its seasons and who offers it.
      for (const total of [60, 120, 135, 135]) {
        const { length } = seasonsOf(await run({ viewer: 'bruno' }))
        await vi.waitFor(() => expect(asked).toHaveLength(total))
        // Long enough for one more, were it to ask.
        await new Promise((resolve) => setTimeout(resolve, 100))
        counts.push([length, asked.length])
      }
      expect(counts).toEqual([
        [0, 60],
        [20, 120],
        [40, 135],
        [45, 135],
      ])
    } finally {
      await engine.dispose()
    }
  })

  test('is kept by show: who follows the same one asks nothing', async () => {
    const fixture = useFixture()
    follow(fixture, 'bruno', 5)
    follow(fixture, 'iara', 5)
    const { asked, network } = fakeTmdb()
    const { engine, run } = engineOf(fixture, network)
    try {
      await until(run, { viewer: 'bruno' }, 5)
      expect(ofShows(asked)).toHaveLength(15)
      asked.length = 0
      expect(seasonsOf(await run({ viewer: 'iara' }))).toHaveLength(5)
      expect(asked).toEqual([])
    } finally {
      await engine.dispose()
    }
  })

  test('is one question a show for the ones everyone gets', async () => {
    const fixture = useFixture()
    const { asked, network } = fakeTmdb([9050701, 9050702])
    const { engine, run } = engineOf(fixture, network)
    try {
      expect(await until(run, {}, 2)).toEqual([
        [VILA, 2],
        [VALE, 2],
      ])
      expect(ofShows(asked)).toHaveLength(2)
    } finally {
      await engine.dispose()
    }
  })

  test('is answered ahead by the daily read', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: new Date('2026-11-20T01:00:00-03:00'),
    })
    const cache = join(fixture.root, 'daily-cache.sqlite')
    const engine = makeEngine({
      ...fixture.vars,
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
      FILMES_CACHE: cache,
    })
    const sheet = 'temporadas-tv-9503'
    try {
      // The clock starts with the engine's first run.
      await engine.run(
        watchlistAdd({ person: 'bruno', film: VILA, addedBy: 'bruno' }),
      )
      expect(cacheRows(cache).some((row) => row['chave'] === sheet)).toBe(false)

      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000)

      vi.useRealTimers()
      await vi.waitFor(
        () =>
          expect(cacheRows(cache).map((row) => row['chave'])).toContain(sheet),
        { timeout: 10_000, interval: 50 },
      )
      // Vera's page then needs nothing of TMDB.
      unlinkSync(join(recordings, `tmdb/${sheet}.json`))
      const outcome = await engine.run(releasesOfTheDay({ viewer: 'vera' }))
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      expect(seasonsOf(outcome.output)).toContainEqual([NORTE, 2])
    } finally {
      vi.useRealTimers()
      await engine.dispose()
    }
  })

  test('is nothing once warm, with the queries of her shows read once', async () => {
    const fixture = useFixture()
    follow(fixture, 'bruno', 15)
    const { asked, network } = fakeTmdb()
    const { engine, run } = engineOf(fixture, network)
    try {
      const counts = await measureQueries(
        async () => {
          await until(run, { viewer: 'bruno' }, 15)
          await run({})
        },
        async () => {
          asked.length = 0
          await run({})
          await run({ viewer: 'bruno' })
        },
      )
      expect(asked).toEqual([])
      // Resolving who she is: the list itself is kept.
      expect(counts.filmesQueries).toBeLessThanOrEqual(2)
    } finally {
      await engine.dispose()
    }
  })
})
