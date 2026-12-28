import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import {
  browseCatalog,
  childBirthYearSet,
  consult,
  DataStore,
  ENGINE_AUTHOR,
  exportData,
  Fetch,
  filmPage,
  history,
  importData,
  makeEngine,
  pairTv,
  personSeen,
  rebuild,
  refreshAgeRatings,
  recommend,
  searchCatalog,
  tvTitles,
  watchlistAdd,
  watchProviders,
  type Vars,
} from '../src/index.ts'
import { engineUsersDb, onSqlite, useFixture, type Fixture } from './fixture.ts'
import {
  OFFLINE,
  recordFailure,
  RECORDED,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'

// The Séries de TV about to open join the Catálogo when the Lançamentos are
// read (#4082, spec #4076). In the fixture's lists (Today 2026-11-20), Luzes
// do Porto (65001) opened and is on Netflix; A Casa do Penhasco (65003) has no
// service and is popular; Feira Livre (65002) has no IMDb id; Fora de Estação
// (65004) opened before the window.

const LUZES = 'tt9408201'
const CASA_DO_PENHASCO = 'tt9408203'

const kept = Effect.flatMap(DataStore, (store) => store.keptAdditions)

const found = async (fixture: Fixture, query: string) => {
  const { films, shows } = await fixture.ok(
    searchCatalog({ query, kinds: ['show', 'film'] }),
    OFFLINE,
  )
  return [...films, ...shows].map((title) => title.id)
}

/** The shows of the list, by tconst. */
const addedShows = async (fixture: Fixture, vars: Vars = OFFLINE) =>
  (await fixture.ok(kept, vars))
    .filter((title) => title.kind === 'show')
    .map((title) => title.tconst)

/** The machine that builds what is published: neither the key nor the
 * app's cache. */
const elsewhere = (fixture: Fixture): Vars => ({
  ...OFFLINE,
  FILMES_CACHE: `${fixture.root}/another-cache.sqlite`,
})

describe('a show premiere joins the Catálogo', () => {
  test('on a service in Brazil or popular, it is found by both titles', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)

    expect(await found(fixture, 'luzes do porto')).toEqual([LUZES])
    expect(await found(fixture, 'Harbour Lights')).toEqual([LUZES])
    expect(await found(fixture, 'the cliff house')).toEqual([CASA_DO_PENHASCO])
    expect(await addedShows(fixture)).toEqual([LUZES, CASA_DO_PENHASCO])
  })

  test('one with no service, past the popularity cut, stays out', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    const list = join(recordings, 'tmdb/estreias-tv-populares.json')
    const answer = JSON.parse(readFileSync(list, 'utf8')) as {
      results: Array<Record<string, unknown>>
    }
    const [casa] = answer.results
    const before = Array.from({ length: 20 }, (_, i) => ({
      ...casa,
      id: 66000 + i,
      name: `Popular ${i}`,
    }))
    writeFileSync(
      list,
      JSON.stringify({ ...answer, results: [...before, casa] }),
    )

    await fixture.ok(releasesOfTheDay({}), {
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
    })

    expect(await addedShows(fixture)).toEqual([LUZES])
  })

  test('its page opens as a show, with what TMDB says of it', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)

    const page = await fixture.ok(
      filmPage({ id: LUZES, viewer: 'bruno' }),
      RECORDED,
    )

    expect(page).toMatchObject({
      kind: 'show',
      title: 'Luzes do Porto',
      originalTitle: 'Harbour Lights',
      year: 2026,
      poster: expect.stringContaining('/lUzEs65001.jpg'),
      synopsis: expect.stringContaining('faroleira'),
      genres: ['Drama'],
      imdbRating: null,
      details: {
        ageRating: '12',
        cast: [{ name: 'Mara Quill', character: 'Isla' }],
        countries: [{ name: 'Reino Unido' }],
      },
    })
    const where = await fixture.ok(watchProviders({ film: LUZES }), RECORDED)
    expect(where).toMatchObject({
      watchProviders: { flatrate: [{ name: 'Netflix' }] },
    })
  })

  test('it takes Já vi and the Watchlist, and is no Candidato', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    await fixture.ok(personSeen({ person: 'bruno', film: LUZES }))
    await fixture.ok(
      watchlistAdd({
        person: 'bruno',
        film: CASA_DO_PENHASCO,
        addedBy: 'bruno',
      }),
    )

    const seen = await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))
    expect(seen.items.map((item) => item.film)).toContain(LUZES)
    const listed = await fixture.ok(
      browseCatalog({ person: 'bruno', onWatchlist: true, kind: 'show' }),
    )
    expect(listed.films.map((film) => film.id)).toContain(CASA_DO_PENHASCO)
    const recommended = await fixture.ok(
      recommend({ attendees: ['dono'], count: 500, kind: 'show' }),
    )
    expect(recommended.films.length).toBeGreaterThan(0)
    const ids = recommended.films.map((film) => film.id)
    expect(ids).not.toContain(LUZES)
    expect(ids).not.toContain(CASA_DO_PENHASCO)
  })

  test('a child sees it only within the age limit, and not with no Brazilian rating', async () => {
    const fixture = useFixture()
    const owner = { owner: 'bruno' }
    const { deviceToken } = await fixture.ok(
      pairTv('casa-do-bruno'),
      undefined,
      owner,
    )
    for (const [person, birthYear] of [
      ['teo', 2013],
      ['iara', 2016],
    ] as const)
      await fixture.ok(
        childBirthYearSet({ person, birthYear }),
        undefined,
        owner,
      )
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const titles = (person: string) =>
      fixture.ok(tvTitles(deviceToken, person, [LUZES, CASA_DO_PENHASCO]))

    expect(await titles('teo')).toEqual([LUZES])
    expect(await titles('iara')).toEqual([])
    expect(
      await fixture.ok(
        tvTitles(
          deviceToken,
          'bruno',
          [LUZES, CASA_DO_PENHASCO],
          ['bruno', 'teo', 'iara'],
        ),
      ),
    ).toEqual([])
  })
})

test('a rating Brazil gives later reaches the children it suits the next day, with no rebuild', async () => {
  const fixture = useFixture()
  const recordings = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
  const owner = { owner: 'bruno' }
  const { deviceToken } = await fixture.ok(
    pairTv('casa-do-bruno'),
    undefined,
    owner,
  )
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2013 }),
    undefined,
    owner,
  )
  await fixture.ok(releasesOfTheDay({}), vars)
  const his = () => fixture.ok(tvTitles(deviceToken, 'teo', [CASA_DO_PENHASCO]))
  expect(await his()).toEqual([])

  writeFileSync(
    join(recordings, 'tmdb/classificacao-tv-65003.json'),
    JSON.stringify({
      id: 65003,
      results: [{ iso_3166_1: 'BR', rating: '12', descriptors: [] }],
    }),
  )
  // The same day has the answer it got.
  await fixture.ok(refreshAgeRatings, vars)
  expect(await his()).toEqual([])

  await fixture.ok(refreshAgeRatings, { ...vars, FILMES_HOJE: '2026-11-21' })

  expect(await his()).toEqual([CASA_DO_PENHASCO])
  // And a rebuild with no TMDB keeps it.
  await fixture.ok(rebuild, elsewhere(fixture))
  expect(await his()).toEqual([CASA_DO_PENHASCO])
})

describe('an added show stays a show', () => {
  /** What the served database says of the shows, with their Fatos. */
  const served = async (fixture: Fixture, vars: Vars) =>
    (
      await fixture.ok(
        consult(
          `SELECT id, kind, titulo, titulo_br, ano FROM filmes WHERE id IN ('${LUZES}', '${CASA_DO_PENHASCO}')
           UNION ALL SELECT filme_id, 'rating', fato_id, idade, data FROM faixas_etarias WHERE filme_id = '${LUZES}'
           UNION ALL SELECT filme_id, 'credit', fato_id, nome, data FROM creditos_tmdb WHERE filme_id = '${LUZES}'
           ORDER BY 1, 2`,
        ),
        vars,
      )
    ).rows

  test('through a rebuild with no TMDB, with the same Fatos', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const joined = await served(fixture, OFFLINE)
    expect(joined).toHaveLength(4)

    await fixture.ok(rebuild, elsewhere(fixture))

    expect(await served(fixture, elsewhere(fixture))).toEqual(joined)
    expect(await found(fixture, 'harbour lights')).toEqual([LUZES])
  })

  test("through a rebuild with TMDB, from the show's sheet", async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)

    await fixture.ok(rebuild, RECORDED)

    const { rows } = await fixture.ok(
      consult(
        `SELECT kind, titulo_br, ano, duracao_min FROM filmes WHERE id = '${LUZES}'`,
      ),
    )
    expect(rows).toEqual([['show', 'Luzes do Porto', 2026, 48]])
  })

  test('through a database swapped in without it', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const joined = await served(fixture, OFFLINE)
    const list = await fixture.ok(kept)
    // The list has the shows, and the database a deploy swapped in does not.
    const swapped = useFixture()
    await swapped.ok(
      Effect.flatMap(DataStore, (store) =>
        store.transactionFiles(
          { author: ENGINE_AUTHOR, message: 'catalog add' },
          () => store.addToCatalog(list),
        ),
      ),
    )

    expect(await served(swapped, OFFLINE)).toEqual(joined)
    expect(await found(swapped, 'harbour lights')).toEqual([LUZES])
  })

  test.skipIf(!onSqlite)('through the export and the import', async () => {
    const fixture = useFixture()
    await fixture.ok(releasesOfTheDay({}), RECORDED)
    const before = await fixture.ok(kept)
    const out = join(fixture.root, 'exported')
    await fixture.ok(exportData(out))
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=T', '-c', 'user.email=t@x', ...args],
        {
          cwd: out,
        },
      )
    git('init', '--quiet')
    git('add', '--all')
    git('commit', '--quiet', '-m', 'export')
    const imported = { FILMES_USERS_DB: join(fixture.root, 'imported.sqlite') }

    await fixture.ok(importData(out), imported)

    expect(await fixture.ok(kept, imported)).toEqual(before)
  })

  test.skipIf(!onSqlite)(
    'and an entry of before the kind reads as a film',
    async () => {
      const fixture = useFixture()
      await fixture.ok(releasesOfTheDay({}), RECORDED)
      const db = new DatabaseSync(engineUsersDb(fixture))
      const version = Number(
        db.prepare('PRAGMA user_version').get()?.['user_version'],
      )
      db.exec(`DELETE FROM catalog_additions WHERE kind = 'show'`)
      db.exec('ALTER TABLE catalog_additions DROP COLUMN kind')
      db.exec('ALTER TABLE catalog_additions DROP COLUMN episodes')
      db.prepare('DELETE FROM schema_migrations WHERE version >= ?').run(
        version - 1,
      )
      db.exec(`PRAGMA user_version = ${version - 2}`)
      db.close()

      const list = await fixture.ok(kept)

      expect(list.length).toBeGreaterThan(0)
      expect(list.map((title) => title.kind)).toEqual(list.map(() => 'film'))
    },
  )
})

test('TMDB is asked for the first seasons of the window, then for the shows airing in it, by popularity, on any service in Brazil or on none', async () => {
  const fixture = useFixture()
  const asked: URL[] = []
  const network: typeof globalThis.fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.pathname === '/3/discover/tv') asked.push(url)
    return Promise.resolve(
      new Response(JSON.stringify({ results: [], total_pages: 1 })),
    )
  }

  await fixture.ok(
    releasesOfTheDay({}).pipe(Effect.provideService(Fetch, network)),
    {
      ...OFFLINE,
      FILMES_GRAVACOES: undefined,
      FILMES_TMDB_CHAVE: 'k',
    },
  )

  const airing = (date: string) => ({
    [`${date}.gte`]: '2026-10-21',
    [`${date}.lte`]: '2027-02-18',
    sort_by: 'popularity.desc',
    include_adult: 'false',
    language: 'pt-BR',
    api_key: 'k',
  })
  const onService = {
    watch_region: 'BR',
    with_watch_monetization_types: 'flatrate|free|ads|rent|buy',
  }
  expect(asked.map((url) => Object.fromEntries(url.searchParams))).toEqual([
    { ...airing('first_air_date'), ...onService },
    airing('first_air_date'),
    { ...airing('air_date'), ...onService },
    airing('air_date'),
  ])
})

describe('TMDB out for the shows', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('the films are as they were, the log has the reason, and the next read tries again', async () => {
    const fixture = useFixture()
    const films = releasesOfTheDay({ kinds: { include: ['film'] } })
    const whole = await fixture.ok(films, RECORDED)
    const other = useFixture()
    const recordings = recordingsCopy(other)
    recordFailure(recordings, 'tmdb', 'estreias-tv-servicos-BR', {
      motivo: 'HTTP 503',
    })
    const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    const listed = await other.ok(releasesOfTheDay({}), vars)

    // The new seasons are other questions, which TMDB answered.
    expect(listed.items.filter((item) => item.kind !== 'season')).toEqual(
      whole.items,
    )
    expect(listed.warnings).toEqual([])
    expect(log.mock.calls.flat().join('\n')).toContain('HTTP 503')
    expect(await addedShows(other, vars)).toEqual([])
  })
})

describe('a day without visitors', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('the app reads the Lançamentos by itself, before the nightly backup', async () => {
    const fixture = useFixture()
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: new Date('2026-11-20T01:00:00-03:00'),
    })
    const engine = makeEngine({ ...fixture.vars, ...RECORDED })
    const shows = async () => {
      const outcome = await engine.run(kept)
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      return outcome.output.filter((title) => title.kind === 'show').length
    }
    try {
      expect(await shows()).toBe(0)

      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000)

      vi.useRealTimers()
      await vi.waitFor(async () => expect(await shows()).toBe(2), {
        timeout: 10_000,
        interval: 50,
      })
    } finally {
      await engine.dispose()
    }
  })

  test('and a process that a deploy started reads too, a while after', async () => {
    const fixture = useFixture()
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      // After the hour: the last process may have ended before it.
      now: new Date('2026-11-20T10:00:00-03:00'),
    })
    const engine = makeEngine({ ...fixture.vars, ...RECORDED })
    const shows = async () => {
      const outcome = await engine.run(kept)
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      return outcome.output.filter((title) => title.kind === 'show').length
    }
    try {
      await shows()
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000)
      expect(await shows()).toBe(0)

      await vi.advanceTimersByTimeAsync(2 * 60 * 1000)

      vi.useRealTimers()
      await vi.waitFor(async () => expect(await shows()).toBe(2), {
        timeout: 10_000,
        interval: 50,
      })
    } finally {
      await engine.dispose()
    }
  })
})
