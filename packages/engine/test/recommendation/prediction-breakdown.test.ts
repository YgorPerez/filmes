// The breakdown of a Nota prevista (#651): how many taste neighbours rated
// the film, their spread on her scale, the films each shares with her, and
// the number before and after the Calibração. It comes from the code that
// gives the Cartaz its number, so the two never disagree.
import { describe, expect, test } from 'vite-plus/test'
import { predictionBreakdown, type Vars } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { PROVA, withKinderNeighbours } from './kinder-neighbours.ts'
import {
  engineRecommendation,
  film,
  tasteWeights,
  weightsWith,
} from './support.ts'

const PEQUENOS_MILAGRES = 'tt9000601'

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
