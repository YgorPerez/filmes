// The Galeria's offer types and year shortcuts (#1177). Under a service
// filter the request says which offers count: subscription and free (the
// default, #559), rent and buy. Recorded TMDB offers
// (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix by
// subscription, free on Pluto TV, for rent on Apple TV and Google Play and
// to buy on Apple TV only. "Este ano" and "Ano passado" count from Today
// (2026-11-20 in the tests), never from the clock.
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  type BrowseRequest,
  type Vars,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDINGS } from './sources/support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const APPLE = 2
const GOOGLE = 3
/** Apple TV+'s id: TMDB lists Apple's store (2) apart, under the same
 * name in Brazil, so the two are one service (#938, #1186). */
const APPLE_TV_PLUS = 350
const HOURS = 'tt9000104'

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
      await ids(fixture, { ...without, offerTypes: ['subscription', 'rent'] }),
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
