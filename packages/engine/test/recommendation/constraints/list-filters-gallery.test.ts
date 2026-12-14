// The Galeria's filters that Pedir filme's steps ask through the list
// filters (#1531, map #1503): "Os 250 de maior nota" (`topRated`), the
// "Classificação até" (`maxAgeRating`) and the offers that count with a
// service (`offerTypes`). Each keeps the films the Galeria's own filter
// keeps, among the Candidatos.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  constraintLabel,
  readConstraints,
  recommend,
  storedConstraints,
  type BrowseRequest,
  type ListFilters,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { RECORDINGS } from '../../sources/support.ts'
import { engineRecommendation } from '../support.ts'

/** Apple TV+ and Apple's store are one service in Brazil (#938); As Horas
 * Lentas is to buy only in the store (tests/fixture/gravacoes/tmdb). */
const APPLE_TV_PLUS = 350
const HOURS = 'tt9000104'

const ids = async (fixture: Fixture, filters: ListFilters) =>
  (
    await engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 100,
      filters,
    })
  ).films.map((film) => film.id)

const browsed = async (fixture: Fixture, request: BrowseRequest) =>
  new Set(
    (await fixture.ok(browseCatalog({ ...request, limit: 60 }))).films.map(
      (film) => film.id,
    ),
  )

describe('the Galeria filters in the list filters', () => {
  test('keeps films in either saga, skipping a series outside the saga catalog', async () => {
    const fixture = useFixture()
    const request = {
      include: { sagas: ['Q9016505', 'Q9016501', 'Q9004901'] },
      exclude: { sagas: ['Q9016506'] },
    }
    expect(await browsed(fixture, request)).toEqual(
      new Set([
        'tt9016501',
        'tt9016502',
        'tt9016503',
        'tt9016504',
        'tt9053903',
      ]),
    )
    expect(await fixture.ok(browseCount(request))).toEqual({ total: 5 })
  })

  test('distinguishes music and studio credits on the same film', async () => {
    const fixture = useFixture()
    const composers = ['Q9055805']
    const studios = ['Q9055807']
    expect(await browsed(fixture, { include: { composers, studios } })).toEqual(
      new Set(['tt9055801']),
    )
    expect(await browsed(fixture, { include: { composers: studios } })).toEqual(
      new Set(),
    )
    expect(
      await fixture.ok(
        browseCount({ include: { composers }, exclude: { studios } }),
      ),
    ).toEqual({ total: 0 })
  })
})

describe('the Galeria filters in the list filters', () => {
  test('the recommendation names the sagas and credits it applied', async () => {
    const fixture = useFixture()
    const filters = {
      include: { sagas: ['Q9016501', 'Q9016505'] },
      exclude: { composers: ['Q9055805'], studios: ['Q9055807'] },
    }
    const result = await engineRecommendation(fixture, {
      seriesOrder: 'off',
      attendees: ['dono'],
      filters,
    })
    expect(result.constraints['list_filters']).toMatchObject({
      ...filters,
      label:
        'só Trilogia do Cais ou Universo da Briga; sem Joana Brito, Estúdio Aurora',
    })
    expect(result.films.map((film) => film.id).sort()).toEqual([
      'tt9016501',
      'tt9016502',
      'tt9016503',
      'tt9016504',
    ])
  })

  test('the top 250 and the age rating keep what the Galeria keeps', async () => {
    const fixture = useFixture()
    const everything = await ids(fixture, {})

    const top = await ids(fixture, { topRated: true })
    const rated = await ids(fixture, { maxAgeRating: '12' })

    const topBrowsed = await browsed(fixture, { topRated: true })
    const ratedBrowsed = await browsed(fixture, { maxAgeRating: '12' })
    expect(top.length).toBeGreaterThan(0)
    expect(top.every((id) => topBrowsed.has(id))).toBe(true)
    expect(everything.filter((id) => topBrowsed.has(id)).sort()).toEqual(
      [...top].sort(),
    )
    expect(rated.every((id) => ratedBrowsed.has(id))).toBe(true)
    expect(everything.filter((id) => ratedBrowsed.has(id)).sort()).toEqual(
      [...rated].sort(),
    )
  })
})

describe('a service in the list filters', () => {
  test('counts the offers under its other TMDB ids, as the Galeria (#1186)', async () => {
    const fixture = useFixture()
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
    const filters: ListFilters = {
      include: { services: [APPLE_TV_PLUS] },
      offerTypes: ['buy'],
    }

    const films = await engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 100, filters },
      tmdb,
    )

    expect(films.films.map((film) => film.id)).toEqual([HOURS])
  })
})

describe('the Galeria filters in the list filters, kept and refused', () => {
  test('they are stored, read back and said', async () => {
    const asked = await Effect.runPromise(
      readConstraints({
        filters: {
          include: { services: [8] },
          offerTypes: ['rent', 'buy'],
          topRated: true,
          maxAgeRating: '14',
        },
      }),
    )
    const stored = storedConstraints(asked)

    expect(stored).toEqual([
      {
        name: 'list_filters',
        include: { services: [8] },
        offerTypes: ['rent', 'buy'],
        topRated: true,
        maxAgeRating: '14',
      },
    ])
    expect(
      constraintLabel({
        name: 'list_filters',
        include: { services: [8] },
        offerTypes: ['rent', 'buy'],
        topRated: true,
        maxAgeRating: '14',
        names: { 8: 'Netflix' },
      }),
    ).toBe(
      'só Netflix, os 250 de maior nota, classificação até 14; conta aluguel ou compra',
    )
  })

  test('the offers alone are no filter, and a wrong one is invalid usage', async () => {
    const fixture = useFixture()
    const none = await Effect.runPromise(
      readConstraints({ filters: { offerTypes: ['rent'] } }),
    )
    expect(storedConstraints(none)).toEqual([])

    for (const filters of [
      { include: { services: [8] }, offerTypes: ['lend'] },
      { maxAgeRating: '13' },
    ] as unknown as ListFilters[]) {
      const outcome = await fixture.run(
        recommend({ attendees: ['dono'], filters }),
      )
      expect((outcome.output as { error: { code: string } }).error.code).toBe(
        'invalid_usage',
      )
    }
  })
})
