// The confidence of the Nota prevista and its safe score (#1702). With
// `k = 10` and `min_shared = 1`, 5 of Iara's taste neighbours rated Maré
// Baixa (102) and 5 rated Pequenos Milagres (601), which she has not seen:
// they agree on Maré Baixa (deviation 0,45) and split on Pequenos Milagres
// (1,71), which they put a little higher (6,87 against 6,8).
//
// The worked numbers, with `prior_raters = 1` and `prior_deviation = 2`:
// Maré Baixa's spread is √((5 × 0,45² + 2²) / 6) = 0,914 and its standard
// error 0,914 / √5 = 0,409. Pequenos Milagres's spread is
// √((5 × 1,71² + 2²) / 6) = 1,762 and its standard error 0,788. Her
// Calibração misses her own Notas by 1,61 (#1723), an error that stays
// with any number of neighbours: Maré Baixa's error is
// √(0,409² + 1,61²) = 1,661, its confidence erf(1 / (1,661 × √2)) = 0,45
// and its safe score 6,8 − 1,66 = 5,14; Pequenos Milagres's is
// √(0,788² + 1,61²) = 1,793, 0,42 and 6,87 − 1,79 = 5,08.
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
      residual: 1.61,
      confidence: 0.45,
    })
    expect(
      film(out, 'Pequenos Milagres').predictedRating?.['iara'],
    ).toMatchObject({ value: 6.87, raters: 5, confidence: 0.42 })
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
      confidence: 0.45,
    })
    expect(prediction?.confidence).toEqual({
      value: 0.45,
      deviation: 0.45,
      residual: 1.61,
      margin: 1,
      safe: 5.14,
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

    // The neighbours gone, the version keeps its raters, deviation and
    // residual.
    const model = await fixture.ok(billboardModel({ session: session.id }))

    const card = model.films.find((f) => f.id === PEQUENOS_MILAGRES)
    expect(card?.predictedRatings).toEqual([
      { person: 'iara', value: 6.87, text: '6,9', raters: 5, confidence: 0.42 },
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

    // 5,14 against 5,08: Maré Baixa first, though its prediction is lower.
    expect(place(films, MARE_BAIXA)).toBeLessThan(
      place(films, PEQUENOS_MILAGRES),
    )
    expect(films.find((f) => f.id === MARE_BAIXA)).toMatchObject({
      predicted: 6.8,
      confidence: 0.45,
      safe: 5.14,
    })
    expect(films.find((f) => f.id === PEQUENOS_MILAGRES)).toMatchObject({
      predicted: 6.87,
      confidence: 0.42,
      safe: 5.08,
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
