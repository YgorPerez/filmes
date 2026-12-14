// The confidence of the Nota prevista and its safe score (#1702). With
// `k = 10` and `min_shared = 1`, 5 of Iara's taste neighbours rated Maré
// Baixa (102) and 5 rated Pequenos Milagres (601), which she has not seen:
// they agree on Maré Baixa (deviation 0,45) and split on Pequenos Milagres
// (1,71), which they put a little higher (6,87 against 6,8).
//
// The worked numbers, with `prior_raters = 1` and `prior_deviation = 2`:
// Maré Baixa's spread is √((5 × 0,45² + 2²) / 6) = 0,914, its standard
// error 0,914 / √5 = 0,409, its confidence erf(1 / (0,409 × √2)) = 0,99
// and its safe score 6,8 − 0,41 = 6,39. Pequenos Milagres's spread is
// √((5 × 1,71² + 2²) / 6) = 1,762, its error 0,788, its confidence
// erf(1 / (0,788 × √2)) = 0,80 and its safe score 6,87 − 0,79 = 6,08.
import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  browseCatalog,
  filmPage,
  predictionBreakdown,
  recommendSession,
  type BrowseFilm,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, weightsWith } from './support.ts'

const MARE_BAIXA = 'tt9000102'
const PEQUENOS_MILAGRES = 'tt9000601'

const tenNeighbours = (fixture: Fixture, z = '1.0') =>
  weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 10\nmin_shared = 1', [
    ['z = 1.0', `z = ${z}`],
  ])

describe('the confidence of the Nota prevista', () => {
  test('comes with every Nota prevista of the Recomendação', async () => {
    const fixture = useFixture()
    const out = await engineRecommendation(
      fixture,
      { attendees: ['iara'], count: 50 },
      tenNeighbours(fixture),
    )

    expect(film(out, 'Maré Baixa').predictedRating?.['iara']).toMatchObject({
      value: 6.8,
      raters: 5,
      deviation: 0.45,
      confidence: 0.99,
    })
    expect(
      film(out, 'Pequenos Milagres').predictedRating?.['iara'],
    ).toMatchObject({ value: 6.87, raters: 5, confidence: 0.8 })
  })
})

describe('the confidence of the Nota prevista', () => {
  test('the film page and its breakdown say the same, and why', async () => {
    const fixture = useFixture()
    const vars = tenNeighbours(fixture)

    const page = await fixture.ok(
      filmPage({ id: MARE_BAIXA, viewer: 'iara' }),
      vars,
    )
    const { prediction } = await fixture.ok(
      predictionBreakdown({ person: 'iara', film: MARE_BAIXA }),
      vars,
    )

    expect(page.viewer?.predicted).toMatchObject({
      text: '6,8',
      raters: 5,
      confidence: 0.99,
    })
    expect(prediction?.confidence).toEqual({
      value: 0.99,
      deviation: 0.45,
      margin: 1,
      safe: 6.39,
    })
  })

  test('the Cartaz reads it from what the version stored', async () => {
    const fixture = useFixture()
    const vars = tenNeighbours(fixture)
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['iara'], count: 50 }),
      vars,
      { owner: 'iara' },
    )

    // The neighbours gone, the version keeps its raters and deviation.
    const model = await fixture.ok(billboardModel({ session: session.id }))

    const card = model.films.find((f) => f.id === PEQUENOS_MILAGRES)
    expect(card?.predictedRatings).toEqual([
      { person: 'iara', value: 6.87, text: '6,9', raters: 5, confidence: 0.8 },
    ])
  })
})

describe('the safe score', () => {
  const predictedOrder = async (fixture: Fixture, z: string) => {
    const page = await fixture.ok(
      browseCatalog({ sort: 'predicted', person: 'iara', limit: 60 }),
      tenNeighbours(fixture, z),
    )
    return page.films
  }
  const place = (films: ReadonlyArray<BrowseFilm>, id: string) => {
    const at = films.findIndex((f) => f.id === id)
    expect(at).toBeGreaterThanOrEqual(0)
    return at
  }

  test("orders Explorar's Nota prevista, which shows the prediction and its confidence", async () => {
    const fixture = useFixture()
    const films = await predictedOrder(fixture, '1.0')

    // 6,39 against 6,08: Maré Baixa first, though its prediction is lower.
    expect(place(films, MARE_BAIXA)).toBeLessThan(
      place(films, PEQUENOS_MILAGRES),
    )
    expect(films.find((f) => f.id === MARE_BAIXA)).toMatchObject({
      predicted: 6.8,
      confidence: 0.99,
      safe: 6.39,
    })
    expect(films.find((f) => f.id === PEQUENOS_MILAGRES)).toMatchObject({
      predicted: 6.87,
      confidence: 0.8,
      safe: 6.08,
    })
    const safe = films.flatMap((f) => (f.safe == null ? [] : [f.safe]))
    expect(safe).toEqual(safe.toSorted((a, b) => b - a))
  })

  test('with z at 0, it is the prediction itself', async () => {
    const fixture = useFixture()
    const films = await predictedOrder(fixture, '0.0')

    expect(place(films, PEQUENOS_MILAGRES)).toBeLessThan(
      place(films, MARE_BAIXA),
    )
  })
})
