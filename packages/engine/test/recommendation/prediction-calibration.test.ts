import { describe, expect, test } from 'vite-plus/test'
import {
  importTrakt,
  parseYaml,
  personView,
  recommendSession,
  yamlToJson,
  type Recommendation,
  type Vars,
  billboardModel,
  browseCatalog,
  filmPage,
  predictionBreakdown,
  type BrowseFilm,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import {
  PROVA,
  theirLowFilms,
  withKinderNeighbours,
} from './kinder-neighbours.ts'
import { zipOf } from '../imports/zip.ts'
import {
  engineRecommendation,
  film,
  tasteWeights,
  weightsWith,
} from './support.ts'

const PEQUENOS_MILAGRES = 'tt9000601'

// Prediction calibration

// The Calibração da Nota prevista [prediction calibration] (#210): the
// taste neighbours' prediction, fitted to what the Pessoa herself gave.
// Vera and her kinder neighbours are in `kinder-neighbours.ts`.

/** Vera's Nota prevista of A Prova, with `pseudoCount` films toward no
 * correction. */
const veraOnProva = async (
  fixture: Fixture,
  catalog: Vars,
  pseudoCount: string,
) => {
  const out = await engineRecommendation(
    fixture,
    { attendees: ['vera'], count: 50 },
    {
      ...catalog,
      ...weightsWith(
        fixture,
        'k = 50\nmin_shared = 10',
        'k = 3\nmin_shared = 5',
        [
          ['min_ratings = 20', 'min_ratings = 9'],
          ['pseudo_count = 20', `pseudo_count = ${pseudoCount}`],
        ],
      ),
    },
  )
  return film(out, 'A Prova')
}

describe('the Pessoa’s prediction error', () => {
  test('averages the calibrated errors on the Já vi scale, each Nota left out', async () => {
    const fixture = useFixture()
    const catalog = await withKinderNeighbours(fixture)
    const view = await fixture.ok(
      personView('vera', { predictionError: true }),
      {
        ...catalog,
        ...tasteWeights(fixture, 3, 5, 9),
      },
    )

    expect(view.predictionError?.films).toBe(9)
    // Each film is scored with the calibration fitted on the other 8, as
    // `evaluate` scores a film the calibration never saw: 1.50951 points.
    // Fitted on all 9 and scored on the same 9 (665/369 × percentile −
    // 611/738, weight 9/29), it would flatter her with 1.45536.
    expect(view.predictionError?.meanAbsoluteError).toBeCloseTo(1.50951, 5)
  })

  test('follows a Nota she gives after it was shown', async () => {
    const fixture = useFixture()
    const vars = {
      ...(await withKinderNeighbours(fixture)),
      ...tasteWeights(fixture, 3, 5, 9),
    }
    const view = () =>
      fixture.ok(personView('vera', { predictionError: true }), vars)
    expect((await view()).predictionError?.films).toBe(9)

    // A 1 to one of the films her neighbours gave 0,5, from Trakt.
    const rated = [
      {
        rated_at: '2025-10-01T20:00:00.000Z',
        rating: 2,
        type: 'movie',
        movie: {
          title: 'Filme da Vera 10',
          year: 2010,
          ids: { trakt: 1, imdb: theirLowFilms[0], tmdb: null },
        },
      },
    ]
    await fixture.ok(
      importTrakt({
        person: 'vera',
        original: 'trakt.zip',
        content: zipOf([
          ['trakt-export/ratings-movies.json', JSON.stringify(rated)],
        ]),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
      vars,
    )

    expect((await view()).predictionError?.films).toBe(10)
  })

  test('is absent below the minimum number of comparable films', async () => {
    const fixture = useFixture()
    const catalog = await withKinderNeighbours(fixture)
    for (const [minShared, minRatings] of [
      [5, 10],
      [9, 9],
    ] as const) {
      const view = await fixture.ok(
        personView('vera', { predictionError: true }),
        {
          ...catalog,
          ...tasteWeights(fixture, 3, minShared, minRatings),
        },
      )

      expect(view.predictionError).toBeUndefined()
    }
  })
})

describe('the calibrated Nota prevista', () => {
  test('a Pessoa whose neighbours are kinder than her gets a lower one', async () => {
    const fixture = useFixture()
    const catalog = await withKinderNeighbours(fixture)

    const prova = await veraOnProva(fixture, catalog, '20')
    const predicted = prova.predictedRating?.['vera']
    // They put A Prova at their percentile 0,737 (14 of 19 below or half
    // equal), which on Vera's scale is 4,07: 8,13 before the calibration.
    expect(predicted?.raw).toBeCloseTo(8.13, 2)
    // Over her 9 films, leaving each out, her percentile is 1,80 × theirs −
    // 0,83. With 9 films and 20 toward no correction, 9/29 of that fit:
    // percentile 0,663, a 3,74 of hers.
    expect(predicted?.value).toBeCloseTo(7.47, 2)
  })

  test('with no pull toward no correction, the fit is all there is', async () => {
    const fixture = useFixture()
    const catalog = await withKinderNeighbours(fixture)

    const prova = await veraOnProva(fixture, catalog, '0')
    // Her 3,0 is where her fit puts their 0,737: a 6 of 10.
    expect(prova.predictedRating?.['vera']?.value).toBeCloseTo(6, 2)
  })

  test('with few comparable films, it stays nearly the raw one', async () => {
    const fixture = useFixture()
    // Quim has 4 Notas, all rated by users 10, 20, 30 and 40; with
    // `min_shared` 3, each still has neighbours when it is left out. Those
    // neighbours read him the wrong way round, so the bare fit is flat
    // (his mean for every film), but 4 films against 20 keep 1/6 of it.
    const quim = (pseudoCount: string) =>
      engineRecommendation(
        fixture,
        { attendees: ['quim'], count: 50 },
        weightsWith(
          fixture,
          'k = 50\nmin_shared = 10',
          'k = 3\nmin_shared = 3',
          [['pseudo_count = 20', `pseudo_count = ${pseudoCount}`]],
        ),
      )
    const shifts = (out: Recommendation) =>
      out.films.flatMap((f) => {
        const p = f.predictedRating?.['quim']
        return p === undefined ? [] : [Math.abs(p.value - p.raw)]
      })

    const bare = shifts(await quim('0'))
    const shrunk = shifts(await quim('20'))
    expect(bare.length).toBeGreaterThan(5)
    expect(Math.max(...bare)).toBeGreaterThan(1.5)
    expect(Math.max(...shrunk)).toBeLessThan(0.3)
  })
})

describe('the calibrated Nota prevista', () => {
  test('the Evidence of the neighbours and its Força do not change', async () => {
    const fixture = useFixture()
    const catalog = await withKinderNeighbours(fixture)

    const bare = await veraOnProva(fixture, catalog, '0')
    const none = await veraOnProva(fixture, catalog, '1e12')
    expect(none.predictedRating?.['vera']?.value).toBeCloseTo(8.13, 2)
    expect(bare.evidence).toEqual(none.evidence)
    expect(bare.evidence['vera']?.[0]?.text).toBe(
      '3 pessoas de gosto parecido deram 6 de 10 em média a este filme',
    )
  })

  test('the Session keeps the calibrated one, not the raw', async () => {
    const fixture = useFixture()
    const catalog = await withKinderNeighbours(fixture)
    const vars = {
      ...catalog,
      ...weightsWith(
        fixture,
        'k = 50\nmin_shared = 10',
        'k = 3\nmin_shared = 5',
        [['min_ratings = 20', 'min_ratings = 9']],
      ),
    }

    const { session } = await fixture.ok(
      recommendSession({ attendees: ['vera'], count: 50 }),
      vars,
      { owner: 'vera' },
    )
    const text = fixture.docs.read(doc('sessions', `${session.id}.md`))
    const front = yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as { recommendation: Array<Record<string, unknown>> }
    const prova = front.recommendation.find((f) => f['id'] === PROVA)
    expect(prova?.['predicted_rating']).toEqual({
      vera: { value: 7.47, raters: 3, deviation: 0, residual: 1.71 },
    })
  })
})

// Prediction confidence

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

const MARE_BAIXA = 'tt9000102'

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
      {
        person: 'iara',
        value: 6.87,
        text: '6,9',
        raters: 5,
        confidence: 0.42,
      },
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

// Prediction breakdown

// The breakdown of a Nota prevista (#651): how many taste neighbours rated
// the film, their spread on her scale, the films each shares with her, and
// the number before and after the Calibração. It comes from the code that
// gives the Cartaz its number, so the two never disagree.

const veraVars = async (fixture: Fixture): Promise<Vars> => ({
  ...(await withKinderNeighbours(fixture)),
  ...weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5', [
    ['min_ratings = 20', 'min_ratings = 9'],
  ]),
})

describe('the breakdown of a Nota prevista', () => {
  test('ends on the Cartaz’s number, the Calibração between raw and calibrated', async () => {
    const fixture = useFixture()
    const vars = await veraVars(fixture)
    const out = await engineRecommendation(
      fixture,
      { attendees: ['vera'], count: 50 },
      vars,
    )
    const shown = film(out, 'A Prova').predictedRating?.['vera']

    const breakdown = await fixture.ok(
      predictionBreakdown({ person: 'vera', film: PROVA }),
      vars,
    )

    expect(breakdown).toMatchObject({
      person: 'vera',
      film: PROVA,
      neighbors: 3,
      raters: 3,
    })
    const { prediction } = breakdown
    expect(prediction?.value).toBe(shown?.value)
    expect(prediction?.raw).toBe(shown?.raw)
    // Users 70, 80 and 90 all gave it 3, their 0,737: 8,13 on her scale.
    expect(prediction?.spread).toEqual({ min: 8.13, median: 8.13, max: 8.13 })
    // Each rated her 9 films.
    expect(prediction?.sharedFilms).toBe(9)
    // Fitted on her 9 films, the Calibração takes 0,66 off.
    expect(prediction?.calibration.films).toBe(9)
    expect(prediction?.calibration.shift).toBeCloseTo(
      shown!.value - shown!.raw,
      2,
    )
    expect(prediction?.calibration.shift).toBeCloseTo(-0.66, 2)
  })

  test('spreads the neighbours as each reads on her scale', async () => {
    const fixture = useFixture()
    const vars = weightsWith(
      fixture,
      'k = 50\nmin_shared = 10',
      'k = 3\nmin_shared = 5',
      [['pseudo_count = 20', 'pseudo_count = 1e12']],
    )
    const out = await engineRecommendation(
      fixture,
      { attendees: ['bruno'], count: 50 },
      vars,
    )

    const { prediction } = await fixture.ok(
      predictionBreakdown({ person: 'bruno', film: PEQUENOS_MILAGRES }),
      vars,
    )

    expect(prediction?.value).toBe(
      film(out, 'Pequenos Milagres').predictedRating?.['bruno']?.value,
    )
    // Each neighbour's percentile read on his scale: 8,53, 7,61 and 8,87.
    expect(prediction?.spread).toEqual({ min: 7.61, median: 8.53, max: 8.87 })
    // With nearly nothing of the fit kept, the Calibração moves nothing.
    expect(prediction?.calibration.shift).toBe(0)
  })

  test('a Pessoa with no taste neighbour has no prediction to explain', async () => {
    const fixture = useFixture()

    const breakdown = await fixture.ok(
      predictionBreakdown({ person: 'teo', film: PEQUENOS_MILAGRES }),
      tasteWeights(fixture, 3, 5),
    )

    expect(breakdown).toEqual({
      person: 'teo',
      film: PEQUENOS_MILAGRES,
      neighbors: 0,
      raters: 0,
      prediction: null,
    })
  })

  test('a film out of the Catálogo is unknown_target', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      predictionBreakdown({ person: 'bruno', film: 'tt0000000' }),
    )

    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'unknown_target' } },
    })
  })
})
