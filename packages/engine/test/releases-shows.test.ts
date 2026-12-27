import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import {
  Fetch,
  makeEngine,
  releases,
  titleNamesSet,
  watchlistAdd,
  type Releases,
  type ReleasesRequest,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import {
  OFFLINE,
  recordFailure,
  RECORDED,
  recordingsCopy,
  releasesOfTheDay,
} from './sources/support.ts'

// The Lançamentos with the shows about to open beside the films (#4084,
// spec #4076). Today is 2026-11-20: Luzes do Porto (65001) opened on
// Netflix, A Casa do Penhasco (65003) comes on no service, and Feira Livre
// (65002) has no IMDb id.

const LUZES = 'tt9408201'

const ids = ({ items }: Releases) => items.map((item) => item.tmdbId)

const read = (fixture: Fixture, request: ReleasesRequest = {}) =>
  fixture.ok(releasesOfTheDay(request), RECORDED)

/** The recordings with the shows of the popular list changed. */
const withPopular = (
  fixture: Fixture,
  change: (show: Record<string, unknown>) => Record<string, unknown>,
) => {
  const recordings = recordingsCopy(fixture)
  const path = join(recordings, 'tmdb/estreias-tv-populares.json')
  const answer = JSON.parse(readFileSync(path, 'utf8')) as {
    results: Array<Record<string, unknown>>
  }
  writeFileSync(
    path,
    JSON.stringify({ ...answer, results: answer.results.map(change) }),
  )
  return { ...RECORDED, FILMES_GRAVACOES: recordings }
}

describe('the Lançamentos have films and shows', () => {
  test('in one order, each with its kind and where it is', async () => {
    const { items } = await read(useFixture())

    expect(
      items.map(({ tmdbId, kind, where, date }) => [
        tmdbId,
        kind,
        where === 'cinema' ? where : (where?.name ?? null),
        date,
      ]),
    ).toEqual([
      [64006, 'film', 'cinema', '2026-11-20'],
      [65003, 'show', null, '2026-12-25'],
      [64004, 'film', 'cinema', '2026-12-10'],
      [64001, 'film', 'cinema', '2026-11-12'],
      [64002, 'film', 'cinema', '2026-11-19'],
      [65001, 'show', 'Netflix', '2026-11-15'],
      [64005, 'film', 'cinema', '2027-02-18'],
      [65002, 'show', null, '2026-11-30'],
      // The new season of Vila Serena (`releases-seasons.test.ts`).
      [9501, 'season', 'Globoplay', '2026-12-03'],
    ])
    expect(items.find((item) => item.tmdbId === 65001)).toMatchObject({
      filmId: LUZES,
      title: 'Luzes do Porto',
      originalTitle: 'Harbour Lights',
      genres: ['Drama'],
    })
  })

  test('a show opens under the names the reader chose', async () => {
    const fixture = useFixture()
    const options = { owner: 'bruno' }
    await fixture.ok(
      titleNamesSet({
        person: 'bruno',
        titleNames: { main: 'original', second: 'brazilian' },
      }),
      RECORDED,
      options,
    )
    const { items } = await fixture.ok(releasesOfTheDay({}), RECORDED, options)
    expect(items.find((item) => item.tmdbId === 65001)).toMatchObject({
      title: 'Harbour Lights',
      secondTitle: 'Luzes do Porto',
      originalTitle: null,
    })
  })

  test('by date, both kinds together', async () => {
    expect(ids(await read(useFixture(), { sort: 'date' }))).toEqual([
      64001, 65001, 64002, 64006, 65002, 9501, 64004, 65003, 64005,
    ])
  })

  test('the window narrows both kinds', async () => {
    const narrowed = await read(useFixture(), {
      from: '2026-11-19',
      to: '2026-12-10',
    })
    expect(ids(narrowed)).toEqual([64006, 64004, 64002, 65002, 9501])
  })
})

describe('the kinds', () => {
  test('include and exclude, as in Explorar', async () => {
    const fixture = useFixture()
    const kept = async (kinds: ReleasesRequest['kinds']) =>
      ids(await read(fixture, { kinds }))

    const films = [64006, 64004, 64001, 64002, 64005]
    const shows = [65003, 65001, 65002, 9501]
    expect(await kept({ include: ['film'] })).toEqual(films)
    expect(await kept({ exclude: ['show'] })).toEqual(films)
    expect(await kept({ include: ['show'] })).toEqual(shows)
    expect(await kept({ include: ['anime'] })).toEqual([])
  })

  test('an anime is one by what TMDB says, before IMDb has it', async () => {
    const fixture = useFixture()
    const vars = withPopular(fixture, (show) =>
      show['id'] === 65003
        ? { ...show, genre_ids: [16, 10765], original_language: 'ja' }
        : show,
    )
    const { items } = await fixture.ok(
      releasesOfTheDay({ kinds: { include: ['anime'] } }),
      vars,
    )
    expect(items).toMatchObject([{ tmdbId: 65003, kind: 'show', anime: true }])
    expect(
      ids(
        await fixture.ok(
          releasesOfTheDay({
            kinds: { include: ['show'], exclude: ['anime'] },
          }),
          vars,
        ),
      ),
    ).toEqual([65001, 65002, 9501])
  })

  test('an unknown kind is the engine refusal', async () => {
    const outcome = await useFixture().run(
      releasesOfTheDay({ kinds: { include: ['season' as 'show'] } }),
      RECORDED,
    )
    expect(outcome.exitCode).toBe(2)
  })
})

describe('the filters on shows', () => {
  test("a show answers to the films' genres", async () => {
    const fixture = useFixture()
    const all = await read(fixture)
    // TMDB's "Sci-Fi & Fantasy" of a show is both.
    expect(all.genres).toEqual(
      expect.arrayContaining(['Ficção científica', 'Fantasia']),
    )
    expect(ids(await read(fixture, { genres: ['Fantasia'] }))).toEqual([65003])
  })

  test('the genres offered are of the kinds on', async () => {
    const { genres } = await read(useFixture(), {
      kinds: { include: ['film'] },
    })
    expect(genres).not.toContain('Fantasia')
  })

  test('cinema has only films, and a service its shows', async () => {
    const fixture = useFixture()
    expect(ids(await read(fixture, { where: ['cinema'] }))).toEqual([
      64006, 64001, 64002,
    ])
    expect(ids(await read(fixture, { where: [8] }))).toContain(65001)
    expect(ids(await read(fixture, { where: [8] }))).not.toContain(65003)
  })

  test('her Watchlist takes a show, and one with no IMDb id is counted out', async () => {
    const fixture = useFixture()
    await read(fixture)
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: LUZES, addedBy: 'bruno' }),
    )
    const listed = await read(fixture, { viewer: 'bruno', onWatchlist: true })
    expect(ids(listed)).toEqual([65001])
    // Ventania and Feira Livre.
    expect(listed.outside).toBe(2)
  })

  test('a child gets the shows her age allows, and none with no rating', async () => {
    const fixture = useFixture()
    const allowed = async (maxAgeRating: '12' | '10') =>
      ids(await read(fixture, { maxAgeRating }))
    expect(await allowed('12')).toEqual([64006, 65001])
    expect(await allowed('10')).toEqual([])
  })
})

describe('a read asks TMDB once', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** A TMDB with `shows` premieres on a service and one film. */
  const fakeTmdb = (shows: number) => {
    const asked: string[] = []
    const answers = (path: string, params: URLSearchParams): unknown => {
      if (path === '/3/discover/tv')
        return {
          total_pages: 1,
          results: params.has('watch_region')
            ? Array.from({ length: shows }, (_, i) => ({
                id: 70001 + i,
                name: `Série ${i}`,
                original_name: `Série ${i}`,
                first_air_date: '2026-11-18',
                popularity: 100 - i,
                genre_ids: [18],
              }))
            : [],
        }
      if (path === '/3/movie/now_playing')
        return {
          total_pages: 1,
          results: [
            {
              id: 71001,
              title: 'Filme',
              original_title: 'Filme',
              release_date: '2026-11-18',
              popularity: 5,
              genre_ids: [18],
            },
          ],
        }
      if (path.startsWith('/3/movie/')) return { results: [] }
      if (path.endsWith('/watch/providers'))
        return {
          results: {
            BR: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] },
          },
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

  test('for every filter, order and viewer, also when they ask together', async () => {
    const fixture = useFixture()
    const { asked, network } = fakeTmdb(3)
    const engine = makeEngine({
      ...fixture.vars,
      ...OFFLINE,
      FILMES_GRAVACOES: undefined,
      FILMES_TMDB_CHAVE: 'k',
    })
    const run = async (request: ReleasesRequest) => {
      const outcome = await engine.run(
        releases(request).pipe(Effect.provideService(Fetch, network)),
      )
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      return outcome.output
    }
    try {
      await Promise.all([run({}), run({ sort: 'date' })])
      await vi.waitFor(async () =>
        expect((await run({})).items).toHaveLength(4),
      )
      // The new seasons are read after the shows.
      await vi.waitFor(() => expect(asked).toHaveLength(14))
      // Two film lists, two show lists and two of new seasons; the film's date and id; each show's
      // id and offers.
      expect(asked.toSorted()).toEqual(
        [
          '/3/movie/now_playing',
          '/3/movie/upcoming',
          '/3/discover/tv',
          '/3/discover/tv',
          '/3/discover/tv',
          '/3/discover/tv',
          '/3/movie/71001/release_dates',
          '/3/movie/71001/external_ids',
          ...[70001, 70002, 70003].flatMap((id) => [
            `/3/tv/${id}/external_ids`,
            `/3/tv/${id}/watch/providers`,
          ]),
        ].toSorted(),
      )
      asked.length = 0
      await run({ kinds: { include: ['show'] } })
      await run({ genres: ['Drama'], viewer: 'bruno' })
      await run({ viewer: 'bruno', seen: 'unseen' })
      expect(asked).toEqual([])
    } finally {
      await engine.dispose()
    }
  })

  test('and one that failed for two who asked together is kept for neither', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    recordFailure(recordings, 'tmdb', 'estreias-tv-servicos-BR', {
      motivo: 'HTTP 503',
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const engine = makeEngine({
      ...fixture.vars,
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
    })
    const count = async (request: ReleasesRequest) => {
      const outcome = await engine.run(releasesOfTheDay(request))
      if (outcome.exitCode !== 0) throw new Error('the list was not read')
      return outcome.output.items.length
    }
    try {
      expect(await Promise.all([count({}), count({ sort: 'date' })])).toEqual([
        6, 6,
      ])
      // TMDB answers again.
      unlinkSync(join(recordings, 'tmdb/estreias-tv-servicos-BR.falha.json'))
      expect([await count({}), await count({ sort: 'date' })]).toEqual([9, 9])
    } finally {
      await engine.dispose()
    }
  })
})
