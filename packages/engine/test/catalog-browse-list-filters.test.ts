// The Galeria's list filters (#988): each filter that takes a list of values
// takes them to include (OR within a field, AND across fields) and to
// exclude (any value takes the film out), and `browseCount` gives the live
// count of the filter sheet. On the fixture's 120 films (LEIAME): Helena
// Prado (Q9000001) directs 101–106 and 3401; As Horas Lentas (tt9000104) is
// on Netflix in TMDB's recorded offers and TMDB knows no offer of the rest.
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  searchFilterItems,
  type BrowseRequest,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDINGS } from './sources/support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const HOURS = 'tt9000104'
const HELENA_PRADO = 'Q9000001'

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string; message: string } }).error

/** Every film of `request`, all pages, sorted. */
async function all(
  fixture: Fixture,
  request: BrowseRequest = {},
  vars = {},
): Promise<string[]> {
  const seen: string[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await fixture.ok(
      browseCatalog({ ...request, limit: 60, cursor }),
      vars,
    )
    seen.push(...page.films.map((f) => f.id))
    if (page.next === null) return seen.sort()
    cursor = page.next
  }
}

const without = (from: ReadonlyArray<string>, out: ReadonlyArray<string>) =>
  from.filter((id) => !out.includes(id))

test('the sheet finds original saga names and resolves linked chips by QID', async () => {
  const fixture = useFixture()
  const sagas = await fixture.ok(searchFilterItems('sagas', 'Brawl Universe'))
  expect(sagas[0]).toEqual({
    id: 'Q9016505',
    label: 'Universo da Briga',
    exact: true,
  })
  expect(await fixture.ok(searchFilterItems('sagas', 'Q9016506'))).toEqual([
    { id: 'Q9016506', label: 'Brawl Universe: Phase One', exact: true },
  ])
  expect(await fixture.ok(searchFilterItems('studios', 'Q9055807'))).toEqual([
    { id: 'Q9055807', label: 'Estúdio Aurora', exact: true },
  ])
  expect(await fixture.ok(searchFilterItems('composers', 'Q9055807'))).toEqual(
    [],
  )
})

describe('exclude', () => {
  test('IMDb genres: a film with any of them is out', async () => {
    const fixture = useFixture()
    const everything = await all(fixture)
    const romanceOrSciFi = await all(fixture, { genres: ['Romance', 'Sci-Fi'] })

    const rest = await all(fixture, {
      exclude: { genres: ['Romance', 'Sci-Fi'] },
    })

    expect(romanceOrSciFi.length).toBeGreaterThan(0)
    expect(rest).toEqual(without(everything, romanceOrSciFi))
  })

  test.each([
    { moods: ['assustador'] },
    { tags: ['enemies to lovers'] },
    { decades: [2020] },
    { countries: ['Q9055402'] },
    { languages: ['Q1321'] },
    { people: [HELENA_PRADO] },
    { sagas: ['Q9016502'] },
    { composers: ['Q9055805'] },
    { studios: ['Q9055807'] },
  ])('%j leaves the complement of its include', async (ask) => {
    const fixture = useFixture()
    const everything = await all(fixture)

    const included = await all(fixture, { include: ask })
    const excluded = await all(fixture, { exclude: ask })

    expect(included.length).toBeGreaterThan(0)
    expect(excluded).toEqual(without(everything, included))
  })

  test('a person keeps her films only in include', async () => {
    const fixture = useFixture()

    expect(await all(fixture, { include: { people: [HELENA_PRADO] } })).toEqual(
      expect.arrayContaining([
        'tt9000101',
        'tt9000102',
        'tt9000103',
        'tt9000104',
        'tt9000105',
      ]),
    )
  })

  test('a streaming service takes out the film on it and keeps the ones TMDB knows nothing of', async () => {
    const fixture = useFixture()
    const everything = await all(fixture)

    const rest = await all(fixture, { exclude: { services: [NETFLIX] } }, TMDB)

    expect(rest).toEqual(without(everything, [HOURS]))
  })
})

describe('include', () => {
  test('is OR within a field and AND across fields', async () => {
    const fixture = useFixture()
    const genres = await all(fixture, { genres: ['Romance', 'Sci-Fi'] })
    const decade = await all(fixture, { include: { decades: [2010] } })

    const both = await all(fixture, {
      include: { genres: ['Romance', 'Sci-Fi'], decades: [2010] },
    })

    expect(both).toEqual(genres.filter((id) => decade.includes(id)))
  })

  test('several countries keep a film of any of them, as the single field joins them', async () => {
    const fixture = useFixture()
    const first = await all(fixture, { country: 'Q9055402' })
    const second = await all(fixture, { language: 'Q1321' })

    expect(
      await all(fixture, {
        country: 'Q9055402',
        include: { countries: ['Q9055402'] },
      }),
    ).toEqual(first)
    expect(await all(fixture, { include: { languages: ['Q1321'] } })).toEqual(
      second,
    )
  })

  test('with the same value included and excluded, nothing passes', async () => {
    const fixture = useFixture()

    expect(
      await all(fixture, {
        include: { genres: ['Drama'] },
        exclude: { genres: ['Drama'] },
      }),
    ).toEqual([])
  })
})

describe('refusals', () => {
  test.each([
    [{ exclude: { decades: [1985] } }, 'decades'],
    [{ include: { countries: ['França'] } }, 'countries'],
    [{ exclude: { services: [0] } }, 'services'],
    [{ exclude: { tags: ['no such tag here'] } }, 'no such tag here'],
    [{ exclude: { moods: ['xpto'] } }, 'xpto'],
    [{ exclude: { awards: ['Q1'] } }, "o prêmio 'Q1'"],
    [{ include: { curatedLists: ['Q1'] } }, "a lista 'Q1'"],
  ] as Array<[BrowseRequest, string]>)(
    '%j is invalid usage',
    async (request, says) => {
      const error = errorOf(await useFixture().run(browseCatalog(request)))

      expect(error.code).toBe('invalid_usage')
      expect(error.message).toContain(says)
    },
  )
})

describe('the count', () => {
  test("is the page's total, with the same filters", async () => {
    const fixture = useFixture()
    const request: BrowseRequest = {
      include: { decades: [2010, 2020] },
      exclude: { genres: ['Drama'] },
    }

    const page = await fixture.ok(browseCatalog(request))
    const count = await fixture.ok(browseCount(request))

    expect(count).toEqual({ total: page.total })
    expect(count.total).toBeGreaterThan(0)
  })

  test('only the Candidatos, with the Recomendação floor', async () => {
    const fixture = useFixture()

    const everything = await fixture.ok(browseCount({}))
    const candidates = await fixture.ok(browseCount({ candidates: true }))
    const floor = await fixture.ok(
      browseCount({ minRating: 7, minVotes: 1000 }),
    )

    expect(everything.total).toBe(120)
    expect(candidates.total).toBeLessThan(everything.total)
    // A film with no IMDb rating is a Candidato on its votes alone.
    expect(candidates.total).toBeGreaterThanOrEqual(floor.total)
  })
})
