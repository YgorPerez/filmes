import { describe, expect, test } from 'vite-plus/test'
import type { Recommendation, Vars } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, tasteWeights } from './support.ts'

// The Nota prevista from fewer than 3 taste neighbours (#1793): it shows,
// with a low confidence, and the neighbours' Evidence still asks for 3.

const bruno = (fixture: Fixture, vars: Vars) =>
  engineRecommendation(fixture, { attendees: ['bruno'], count: 50 }, vars)

const neighbours = (out: Recommendation, title: string) =>
  (film(out, title).evidence['bruno'] ?? []).filter((e) =>
    e.text.includes('gosto parecido'),
  )

describe('the predicted rating', () => {
  test('comes from 1 or 2 neighbours too, with a low confidence and no Evidence (#1793)', async () => {
    const fixture = useFixture()
    const one = await bruno(fixture, tasteWeights(fixture, 1, 5))
    const two = await bruno(fixture, tasteWeights(fixture, 2, 5))

    const of = (out: Recommendation) =>
      film(out, 'Pequenos Milagres').predictedRating?.['bruno']
    expect(of(one)?.raters).toBe(1)
    expect(of(two)?.raters).toBe(2)
    // One or two neighbours who agree say no more than the prior: the
    // spread is read as at least `prior_deviation` (2). One: √((4 + 4) / 2)
    // = 2, erf(1 / (2√2)) = 0,38; two: √((8 + 4) / 3 / 2) = 1,41, 0,52.
    // Three who spread that much would read 1,15 and 0,61.
    expect(of(one)?.confidence).toBe(0.38)
    expect(of(two)?.confidence).toBe(0.52)
    // The Evidence of the neighbours still asks for 3.
    expect(neighbours(one, 'Pequenos Milagres')).toEqual([])
    expect(neighbours(two, 'Pequenos Milagres')).toEqual([])
  })
})
