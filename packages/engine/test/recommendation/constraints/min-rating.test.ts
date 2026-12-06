// Nota mínima and votos mínimos (`minRating`, `minVotes`, #648): above the
// Catálogo's fixed floor (IMDb 7 and 1.000 votes), the film below what was
// asked leaves. In the fixture (LEIAME) only As Horas Lentas (7,4, 28.000
// votes) and Obra-Prima (8,5, 1.000 votes) have an IMDb rating.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  readConstraints,
  recommend,
  storedConstraints,
  type Recommendation,
  type RecommendRequest,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { engineRecommendation, titles } from '../support.ts'

const all = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100, ...request })

const invalid = async (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) => {
  const outcome = await fixture.run(
    recommend({ attendees: ['dono'], ...request }),
  )
  expect(outcome.exitCode).toBe(2)
  return (outcome.output as { error: { code: string; message: string } }).error
}

describe('the minimum IMDb rating', () => {
  test('a film at 7,4 leaves with 7,5, and so does one with no rating', async () => {
    const out = await all(useFixture(), { minRating: 7.5 })

    expect(titles(out)).toEqual(['Obra-Prima'])
    expect(out.constraints['min_rating']).toMatchObject({ rating: 7.5 })
  })

  test('at the floor it removes nothing', async () => {
    const fixture = useFixture()
    const before = titles(await all(fixture))

    const out = await all(fixture, { minRating: 7 })

    expect(titles(out)).toEqual(before)
    expect(out.constraints['min_rating']).toMatchObject({ removed: 0 })
  })

  test('goes from 7 to 9,5 in steps of 0,5', async () => {
    expect(await invalid(useFixture(), { minRating: 7.3 })).toEqual({
      code: 'invalid_usage',
      message: 'a nota mínima vai de 7 a 9,5, de meio em meio ponto (veio 7,3)',
    })
    expect((await invalid(useFixture(), { minRating: 10 })).code).toBe(
      'invalid_usage',
    )
    expect((await invalid(useFixture(), { minRating: 6.5 })).code).toBe(
      'invalid_usage',
    )
  })

  test('the Session stores it, and it reads "nota 7,5+ no IMDb"', async () => {
    const asked = await Effect.runPromise(readConstraints({ minRating: 7.5 }))

    expect(storedConstraints(asked)).toEqual([
      { name: 'min_rating', rating: 7.5 },
    ])
    expect(constraintLabel({ name: 'min_rating', rating: 7.5 })).toBe(
      'nota 7,5+ no IMDb',
    )
  })
})

describe('the minimum IMDb votes', () => {
  test('the film with fewer votes leaves', async () => {
    const fixture = useFixture()
    expect(titles(await all(fixture))).toContain('Obra-Prima')

    const after = titles(await all(fixture, { minVotes: 20_000 }))

    expect(after).toContain('As Horas Lentas') // 28.000
    expect(after).not.toContain('Obra-Prima') // 1.000
  })

  test('goes from 1.000 to 1.000.000', async () => {
    expect(await invalid(useFixture(), { minVotes: 2_000_000 })).toEqual({
      code: 'invalid_usage',
      message: 'os votos mínimos vão de 1.000 a 1.000.000 (veio 2.000.000)',
    })
    expect((await invalid(useFixture(), { minVotes: 999 })).code).toBe(
      'invalid_usage',
    )
  })

  test('the Session stores it, and it reads "50.000+ votos no IMDb"', async () => {
    const asked = await Effect.runPromise(readConstraints({ minVotes: 50_000 }))

    expect(storedConstraints(asked)).toEqual([
      { name: 'min_votes', votes: 50_000 },
    ])
    expect(constraintLabel({ name: 'min_votes', votes: 50_000 })).toBe(
      '50.000+ votos no IMDb',
    )
  })
})
