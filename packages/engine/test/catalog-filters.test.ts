import { expect, test, describe } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  searchFilterItems,
  type BrowseRequest,
  type Vars,
  browseOptions,
  billboard,
  billboardModel,
  confirmTonight,
  JUSTWATCH_ATTRIBUTION,
  recommendSession,
  TMDB_ATTRIBUTION,
  watchProviders,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDINGS, cacheRows } from './sources/support.ts'
import { weightsWith } from './recommendation/support.ts'
import { join } from 'node:path'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const

const NETFLIX = 8

const HOURS = 'tt9000104'

const APPLE = 2

// Catalog browse age rating

// The Galeria's ClassInd filter (#1102): "Classificação até" keeps the films
// whose rating, by the stored part of the `child` chain, is at most the
// badge. ClassInd beats every other system; else the highest of the others
// holds; a film with no rating the table takes, or an IMDb adult, is out.

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string } }).error

const sortedIds = async (
  fixture: ReturnType<typeof useFixture>,
  maxAgeRating: 'L' | '10' | '12' | '14' | '16' | '18',
) =>
  (
    await fixture.ok(browseCatalog({ maxAgeRating, sort: 'title', limit: 60 }))
  ).films
    .map((film) => film.id)
    .sort()

test('up to L keeps the films rated L, a free label that counts as none leaves the other system', async () => {
  const fixture = useFixture()

  // tt9000101 is ClassInd L; tt9000102 is Kijkwijzer AL (the CNC's "tous
  // publics" counts as no information).
  expect(await sortedIds(fixture, 'L')).toEqual(['tt9000101', 'tt9000102'])
})

test('up to 12: ClassInd beats a stricter MPA, and a 6 or a 7 passes under 10', async () => {
  const fixture = useFixture()

  expect(await sortedIds(fixture, '10')).toEqual([
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000403',
    'tt9000503',
  ])
  // tt9000104 is ClassInd 12 over an MPA R; tt9000105 is PG and 12A, the
  // highest holding; tt9000202 is the CNC's -12.
  expect(await sortedIds(fixture, '12')).toEqual([
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000104',
    'tt9000105',
    'tt9000202',
    'tt9000403',
    'tt9000503',
  ])
})

test('up to 14 lets ClassInd 14 and PG-13 in, not an R; a film with no rating is out', async () => {
  const fixture = useFixture()

  const ids = await sortedIds(fixture, '14')

  expect(ids).toContain('tt9055801')
  expect(ids).toContain('tt9000303')
  expect(ids).not.toContain('tt9000401')
  // EIRIN's G is no information: no rating, so out.
  expect(ids).not.toContain('tt9000203')
  expect(ids).toHaveLength(10)
})

test('the count reads the same filter', async () => {
  const fixture = useFixture()

  expect(await fixture.ok(browseCount({ maxAgeRating: '12' }))).toEqual({
    total: 8,
  })
})

test('a badge off the ClassInd scale fails', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    browseCatalog({ maxAgeRating: '13' as 'L' }),
  )

  expect(errorOf(outcome).code).toBe('invalid_usage')
})

// Catalog browse list filters

// The Galeria's list filters (#988): each filter that takes a list of values
// takes them to include (OR within a field, AND across fields) and to
// exclude (any value takes the film out), and `browseCount` gives the live
// count of the filter sheet. On the fixture's 120 films (LEIAME): Helena
// Prado (Q9000001) directs 101–106 and 3401; As Horas Lentas (tt9000104) is
// on Netflix in TMDB's recorded offers and TMDB knows no offer of the rest.

const HELENA_PRADO = 'Q9000001'

const filterError = (outcome: { exitCode: number; output: unknown }) =>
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
    const romanceOrSciFi = await all(fixture, {
      genres: ['Romance', 'Sci-Fi'],
    })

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
      const error = filterError(await useFixture().run(browseCatalog(request)))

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

// Catalog browse offers

// The Galeria's offer types and year shortcuts (#1177). Under a service
// filter the request says which offers count: subscription and free (the
// default, #559), rent and buy. Recorded TMDB offers
// (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix by
// subscription, free on Pluto TV, for rent on Apple TV and Google Play and
// to buy on Apple TV only. "Este ano" and "Ano passado" count from Today
// (2026-11-20 in the tests), never from the clock.

const GOOGLE = 3
/** Apple TV+'s id: TMDB lists Apple's store (2) apart, under the same
 * name in Brazil, so the two are one service (#938, #1186). */
const APPLE_TV_PLUS = 350

const ids = async (
  fixture: Fixture,
  request: BrowseRequest,
  vars: Vars = TMDB,
) => (await fixture.ok(browseCatalog(request), vars)).films.map((f) => f.id)

describe('the offer types of a service filter', () => {
  test('rent and buy count only when asked', async () => {
    const fixture = useFixture()
    const apple = { services: [APPLE] }
    const google = { services: [GOOGLE] }

    expect(await ids(fixture, apple)).toEqual([])
    expect(await ids(fixture, { ...apple, offerTypes: ['buy'] })).toEqual([
      HOURS,
    ])
    expect(await ids(fixture, { ...google, offerTypes: ['rent'] })).toEqual([
      HOURS,
    ])
    expect(await ids(fixture, { ...google, offerTypes: ['buy'] })).toEqual([])
  })

  test('a type left out no longer counts, and none is the default', async () => {
    const fixture = useFixture()
    const netflix = { services: [NETFLIX] }

    expect(await ids(fixture, { ...netflix, offerTypes: ['free'] })).toEqual([])
    expect(await ids(fixture, { ...netflix, offerTypes: [] })).toEqual([HOURS])
  })

  test('an excluded service takes the film out by the same types', async () => {
    const fixture = useFixture()
    const without = { exclude: { services: [APPLE] } }

    expect(await ids(fixture, without)).toContain(HOURS)
    expect(
      await ids(fixture, {
        ...without,
        offerTypes: ['subscription', 'rent'],
      }),
    ).not.toContain(HOURS)
  })

  test('a service counts the offers under its other TMDB ids (#1186)', async () => {
    const fixture = useFixture()

    expect(
      await ids(fixture, { services: [APPLE_TV_PLUS], offerTypes: ['buy'] }),
    ).toEqual([HOURS])
    expect(
      await ids(fixture, {
        exclude: { services: [APPLE_TV_PLUS] },
        offerTypes: ['subscription', 'rent'],
      }),
    ).not.toContain(HOURS)
  })

  test('with no service asked they change nothing', async () => {
    const fixture = useFixture()

    expect(await ids(fixture, { offerTypes: ['buy'] })).toEqual(
      await ids(fixture, {}),
    )
  })

  test('a type outside the list fails', async () => {
    const outcome = await useFixture().run(
      browseCatalog({ services: [NETFLIX], offerTypes: ['pirate' as 'buy'] }),
      TMDB,
    )

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

// The fixture's newest films are of 2022 (4), 2023 (2) and 2024 (1).
const IN_2023 = { FILMES_HOJE: '2023-06-01' } as const

describe('the year shortcuts', () => {
  test('“Este ano” and “Ano passado” are Today’s year and the one before', async () => {
    const fixture = useFixture()
    const year = (n: number) =>
      fixture.ok(browseCatalog({ since: n, until: n }), IN_2023)

    const now = await fixture.ok(
      browseCatalog({ releaseYear: 'this' }),
      IN_2023,
    )
    const last = await fixture.ok(
      browseCatalog({ releaseYear: 'last' }),
      IN_2023,
    )

    expect(now).toEqual(await year(2023))
    expect(now.total).toBe(2)
    expect(last).toEqual(await year(2022))
    expect(last.total).toBe(4)
  })

  test('follows Today: a year with no film yet is empty', async () => {
    const page = await useFixture().ok(browseCatalog({ releaseYear: 'this' }))

    expect(page.films).toEqual([])
  })

  test('the count of the filter sheet reads it too', async () => {
    const count = await useFixture().ok(
      browseCount({ releaseYear: 'last' }),
      IN_2023,
    )

    expect(count.total).toBe(4)
  })

  test('a shortcut outside the list fails', async () => {
    const outcome = await useFixture().run(
      browseCatalog({ releaseYear: 'next' as 'this' }),
    )

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

// Catalog browse services

// The Galeria's streaming filter (#559): under `services` the engine walks
// the other filters' result in the chosen order, asks each film's Brazilian
// offers (#478) and keeps the ones on a service by subscription, free or
// with ads, up to `[watch_providers] reach` films a page. Recorded TMDB
// offers (tests/fixture/gravacoes/tmdb): As Horas Lentas, the 13th most
// voted, is on Netflix by subscription, free on Pluto TV and only for rent
// or to buy on Apple TV; TMDB has no Brazilian offer of the others.

const PLUTO = 300

const browse = (fixture: Fixture, request: BrowseRequest, vars: Vars = TMDB) =>
  fixture.ok(browseCatalog(request), vars)

const reach = (fixture: Fixture, n: number): Vars => ({
  ...TMDB,
  ...weightsWith(fixture, 'reach = 200', `reach = ${n}`),
})

describe('a service filter', () => {
  test('keeps a film on the service by subscription or free', async () => {
    const fixture = useFixture()

    const netflix = await browse(fixture, { services: [NETFLIX] })
    const pluto = await browse(fixture, { services: [PLUTO] })

    expect(netflix.films.map((f) => f.id)).toEqual([HOURS])
    expect(pluto.films.map((f) => f.id)).toEqual([HOURS])
    expect(netflix.streaming).toEqual({ looked: 120, stopped: false })
    expect(netflix.next).toBeNull()
    expect(netflix.warnings).toEqual([])
  })

  test('a film only for rent or to buy on the service is out', async () => {
    const page = await browse(useFixture(), { services: [APPLE] })

    expect(page.films).toEqual([])
  })

  test('walks the other filters’ result, whose count stays the total', async () => {
    const fixture = useFixture()

    const page = await browse(fixture, {
      services: [NETFLIX],
      since: 2021,
      until: 2021,
    })
    const plain = await browse(fixture, { since: 2021, until: 2021 })

    expect(page.films.map((f) => f.id)).toEqual([HOURS])
    expect(page.total).toBe(plain.total)
    expect(page.streaming?.looked).toBe(plain.total)
  })

  test('stops at the reach, and the cursor goes on from the last film looked at', async () => {
    const fixture = useFixture()
    const vars = reach(fixture, 10)

    const first = await browse(fixture, { services: [NETFLIX] }, vars)
    const second = await browse(
      fixture,
      { services: [NETFLIX], cursor: first.next ?? undefined },
      vars,
    )

    expect(first.films).toEqual([])
    expect(first.streaming).toEqual({ looked: 10, stopped: true })
    expect(first.next).not.toBeNull()
    expect(second.films.map((f) => f.id)).toEqual([HOURS])
    expect(second.streaming).toEqual({ looked: 20, stopped: true })
  })

  test('a full page stops the walk at its last film', async () => {
    const fixture = useFixture()

    const page = await browse(fixture, { services: [NETFLIX], limit: 1 })
    const after = await browse(fixture, {
      services: [NETFLIX],
      limit: 1,
      cursor: page.next ?? undefined,
    })

    expect(page.films.map((f) => f.id)).toEqual([HOURS])
    expect(page.streaming).toEqual({ looked: 13, stopped: false })
    expect(after.films).toEqual([])
    expect(after.streaming).toEqual({ looked: 120, stopped: false })
    expect(after.next).toBeNull()
  })

  test('without the TMDB key it is off, with a warning', async () => {
    const fixture = useFixture()
    const plain = await browse(fixture, {}, {})

    const page = await browse(
      fixture,
      { services: [NETFLIX] },
      { FILMES_GRAVACOES: RECORDINGS },
    )

    expect(page.films).toEqual(plain.films)
    expect(page.streaming).toBeUndefined()
    expect(page.warnings).toEqual([
      'O filtro de streaming não vale agora: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.',
    ])
  })

  test('a service that is not a TMDB provider id fails', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(browseCatalog({ services: [0] }), TMDB)

    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
  })
})

test('browseOptions lists the streaming services by TMDB provider id, each once', async () => {
  const options = await useFixture().ok(browseOptions)

  expect(options.services.slice(0, 3)).toEqual([
    { id: 8, name: 'Netflix' },
    { id: 119, name: 'Prime Video' },
    { id: 337, name: 'Disney+' },
  ])
  expect(new Set(options.services.map((s) => s.id)).size).toBe(
    options.services.length,
  )
})

// Watch providers

// Where to watch a film in Brazil (#478): TMDB's watch providers, from
// JustWatch, grouped by kind of offer, with the TMDB watch page as the link.

const WATCH_PROVIDERS_TMDB = {
  FILMES_TMDB_CHAVE: 'x',
  FILMES_GRAVACOES: RECORDINGS,
}
const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

/** The day TMDB answered: the tests' Hoje, since nothing was cached. */
const CHECKED = { checkedOn: '2026-11-20' }

const NOTHING = {
  ...CHECKED,
  flatrate: [],
  free: [],
  ads: [],
  rent: [],
  buy: [],
}

const WATCH_PROVIDERS_HOURS = {
  ...CHECKED,
  link: 'https://www.themoviedb.org/movie/9104-as-horas-lentas/watch?locale=BR',
  flatrate: [
    {
      id: 8,
      name: 'Netflix',
      logo: 'https://image.tmdb.org/t/p/w92/nEtFlIx9104.jpg',
    },
    {
      id: 167,
      name: 'Claro video',
      logo: 'https://image.tmdb.org/t/p/w92/mUbIpLaY9104.jpg',
    },
  ],
  free: [
    {
      id: 300,
      name: 'Pluto TV',
      logo: 'https://image.tmdb.org/t/p/w92/pLuTo9104.jpg',
    },
  ],
  ads: [],
  rent: [
    { id: 3, name: 'Google Play Filmes', logo: null },
    {
      id: 2,
      name: 'Apple TV',
      logo: 'https://image.tmdb.org/t/p/w92/aPpLe9104.jpg',
    },
  ],
  buy: [
    {
      id: 2,
      name: 'Apple TV',
      logo: 'https://image.tmdb.org/t/p/w92/aPpLe9104.jpg',
    },
  ],
}

describe('watchProviders, for one film', () => {
  test('the Brazilian offers grouped by kind, in TMDB’s display order, with the watch page', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(
      watchProviders({ film: 'tt9000104' }),
      WATCH_PROVIDERS_TMDB,
    )

    expect(out).toEqual({
      film: 'tt9000104',
      watchProviders: WATCH_PROVIDERS_HOURS,
      attributions: [TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION],
      warnings: [],
    })
  })

  test('a film TMDB has with no entry for Brazil is an explicit empty value', async () => {
    const fixture = useFixture()

    const salt = await fixture.ok(
      watchProviders({ film: 'tt9000105' }),
      WATCH_PROVIDERS_TMDB,
    )
    const premiere = await fixture.ok(
      watchProviders({ film: 'tt9000203' }),
      WATCH_PROVIDERS_TMDB,
    )

    for (const out of [salt, premiere]) {
      expect(out.watchProviders).toEqual({ link: null, ...NOTHING })
      expect(out.attributions).toEqual([
        TMDB_ATTRIBUTION,
        JUSTWATCH_ATTRIBUTION,
      ])
    }
  })

  test('a Série de TV asks TMDB by its /tv/ id, not its /movie/ one', async () => {
    const out = await useFixture().ok(
      watchProviders({ film: 'tt9050701' }),
      WATCH_PROVIDERS_TMDB,
    )

    expect(out.watchProviders).toEqual({
      ...NOTHING,
      link: 'https://www.themoviedb.org/tv/9501-vila-serena/watch?locale=BR',
      flatrate: [
        {
          id: 307,
          name: 'Globoplay',
          logo: 'https://image.tmdb.org/t/p/w92/gLoBoPlAy9501.jpg',
        },
      ],
    })
  })
})

describe('watchProviders, when TMDB has no answer', () => {
  test('a film TMDB does not know has no value, not an empty one', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(
      watchProviders({ film: 'tt9000102' }),
      WATCH_PROVIDERS_TMDB,
    )

    expect(out.watchProviders).toBeNull()
    expect(out.attributions).toEqual([])
  })

  test('without the TMDB key, no value and a warning', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(watchProviders({ film: 'tt9000104' }), NO_TMDB)

    expect(out.watchProviders).toBeNull()
    expect(out.warnings).toHaveLength(1)
    expect(out.warnings[0]).toContain('FILMES_TMDB_CHAVE')
  })

  test('the answer is cached for 7 days, the card’s lookup for 6 months', async () => {
    const fixture = useFixture()

    await fixture.ok(
      watchProviders({ film: 'tt9000104' }),
      WATCH_PROVIDERS_TMDB,
    )

    const expiry = Object.fromEntries(
      cacheRows(join(fixture.root, 'filmes-cache.sqlite')).map((row) => [
        row['chave'],
        row['expira_em'],
      ]),
    )
    expect(expiry).toEqual({
      'find-tt9000104-pt-BR': '2027-05-21',
      'provedores-9104-BR': '2026-11-27',
    })
  })

  test('a film out of the Catálogo is unknown_target', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      watchProviders({ film: 'tt0000000' }),
      WATCH_PROVIDERS_TMDB,
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })
})

describe('on the Cartaz', () => {
  test('each card TMDB knows carries where to watch it; the others none', async () => {
    const fixture = useFixture()
    // Sal e Ferrugem (tt9000105) is among Bruno's first seven (#997).
    const session = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 7 }),
    )

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      WATCH_PROVIDERS_TMDB,
    )

    const card = (id: string) => out.billboard.films.find((f) => f.id === id)!
    expect(card('tt9000104').watchProviders).toEqual(WATCH_PROVIDERS_HOURS)
    expect(card('tt9000105').watchProviders).toEqual({
      link: null,
      ...NOTHING,
    })
    const unknown = out.billboard.films.filter(
      (f) => !['tt9000104', 'tt9000105', 'tt9000203'].includes(f.id),
    )
    expect(unknown.length).toBeGreaterThan(0)
    for (const film of unknown)
      expect(film).not.toHaveProperty('watchProviders')
    expect(out.warnings).toEqual([])
  })

  test('without the TMDB key, no card has it, and the Cartaz warns', async () => {
    const fixture = useFixture()
    const session = await fixture.ok(recommendSession({ attendees: ['dono'] }))

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      NO_TMDB,
    )

    for (const film of out.billboard.films)
      expect(film).not.toHaveProperty('watchProviders')
    expect(out.warnings.some((w) => w.includes('FILMES_TMDB_CHAVE'))).toBe(true)
  })

  test('Hoje é este carries its card’s (#482)', async () => {
    const fixture = useFixture()
    const session = await fixture.ok(recommendSession({ attendees: ['dono'] }))
    const id = session.session.id
    const { attendees } = await fixture.ok(billboardModel({ session: id }))
    await fixture.ok(
      confirmTonight({ session: id, film: 'tt9000104' }),
      undefined,
      { owner: attendees[0]!.slug },
    )

    const known = await fixture.ok(
      billboardModel({ session: id }),
      WATCH_PROVIDERS_TMDB,
    )
    expect(known.tonight?.watchProviders).toEqual(WATCH_PROVIDERS_HOURS)
  })
})
