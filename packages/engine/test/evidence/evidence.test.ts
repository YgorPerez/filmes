import * as names from '../python-names.ts'
import { expect, test, describe } from 'vite-plus/test'
import {
  evidenceToJson,
  KINDS,
  makeEvidence,
  requestLine,
  RULE_NAMES,
  STRENGTHS,
  withoutFact,
  type Weights,
  ratingPercentile,
  ratingScale,
  ratingStrength,
  type RatingPercentile,
  ratingAtPercentile,
  tasteNeighborsStrength,
} from '../../src/index.ts'

const CUTS: RatingPercentile = {
  min_ratings: 10,
  strong: 0.9,
  moderate: 0.7,
  weak: 0.4,
  weak_against: 0.2,
  moderate_against: 0.1,
}

const counts = (ratings: readonly number[]): Map<number, number> => {
  const out = new Map<number, number>()
  for (const r of ratings) out.set(r, (out.get(r) ?? 0) + 1)
  return out
}

// Evidence

// The Evidence a film line and a
// Presente with no Fact get, the shape the result prints, and the names of
// the closed lists, which are Python's in English.

const weights: Pick<Weights, 'strength'> = {
  strength: {
    multiplier: { strong: 1, moderate: 0.6, weak: 0.3, guess: 0 },
  },
}

test('a Presente with no Fact gets a weak guess that adds nothing', () => {
  expect(evidenceToJson(withoutFact('bruno', 'tt9000101'), weights)).toEqual({
    person: 'bruno',
    text: 'sem fato',
    source: null,
    date: null,
    strength: 'weak',
    kind: 'guess',
    factId: null,
    contribution: 0,
  })
})

test('a request line is strong metadata about the film, adding nothing', () => {
  const line = requestLine(
    'tt9000101',
    'dura 1h44',
    'IMDb',
    '2026-11-01',
    'filmes:abc',
  )

  expect(line).toMatchObject({
    person: null,
    strength: 'strong',
    kind: 'metadata',
    base: 0,
    seen: false,
    countsAsFact: true,
  })
  expect(evidenceToJson(line, weights).contribution).toBe(0)
})

test('the contribution prints rounded to 4 places', () => {
  const evidence = makeEvidence({
    person: 'bruno',
    filmId: 'tt9000101',
    text: 'deu 9 de 10 a X',
    source: 'Letterboxd do Bruno',
    date: '2025-06-01',
    strength: 'moderate',
    kind: 'rating',
    factId: 'notas:abc',
    base: 1 / 3,
  })

  expect(evidenceToJson(evidence, weights).contribution).toBe(0.2)
  expect(evidence.seen).toBe(false)
})

test('the printed keys are the output table’s', () => {
  expect(
    evidenceToJson(withoutFact('bruno', 'tt9000101'), weights),
  ).toStrictEqual({
    person: 'bruno',
    text: 'sem fato',
    source: null,
    date: null,
    strength: 'weak',
    kind: 'guess',
    factId: null,
    contribution: 0,
  })
})

test('Força, Tipo and Regra names are Python’s, in English', () => {
  expect(new Set(STRENGTHS)).toEqual(
    new Set(
      Object.entries(names.STRENGTHS)
        .filter(([pt]) => pt !== 'palpite')
        .map(([, en]) => en),
    ),
  )
  expect(new Set(KINDS)).toEqual(new Set(Object.values(names.KINDS)))
  expect(new Set(RULE_NAMES)).toEqual(new Set(Object.values(names.RULES)))
})

// Percentile

// The ruler reads a Nota by its percentile on the Pessoa's scale (#172):
// her own Notas, or the MovieLens population's below a minimum.

/** The cut points of `config/weights.toml`, with `min_ratings` lowered
 * from 20 to 10 so that a scale of ten Notas is her own. */

/** Counts by value from a list of Notas. */

// Ten Notas of someone who gives 4 or more to almost everything.
const ENTHUSIAST = counts([5, 5, 5, 5, 4.5, 4.5, 4, 4, 4, 2])

describe('the percentile of a Nota', () => {
  test('is the share of her Notas below it plus half of the equal ones', () => {
    const scale = ratingScale(ENTHUSIAST, new Map(), CUTS)
    expect(ratingPercentile(scale, 5)).toBeCloseTo(0.8)
    expect(ratingPercentile(scale, 4.5)).toBeCloseTo(0.5)
    expect(ratingPercentile(scale, 4)).toBeCloseTo(0.25)
    expect(ratingPercentile(scale, 2)).toBeCloseTo(0.05)
  })

  test('is one half on an empty scale', () => {
    expect(ratingPercentile(ratingScale(new Map(), new Map(), CUTS), 3)).toBe(
      0.5,
    )
  })
})

describe('the Força of a Nota by its percentile', () => {
  test('an enthusiast’s 4 speaks against the film, and her 5 is not strong', () => {
    const scale = ratingScale(ENTHUSIAST, new Map(), CUTS)
    expect(ratingStrength(scale, 5)).toEqual(['moderate', 1])
    expect(ratingStrength(scale, 4.5)).toEqual(['weak', 1])
    expect(ratingStrength(scale, 4)).toEqual(['weak', -1])
    expect(ratingStrength(scale, 2)).toEqual(['strong', -1])
  })

  test('her top 10% is strong, whatever the value', () => {
    const scale = ratingScale(
      counts([3.5, 3, 3, 3, 2.5, 2.5, 2, 2, 1.5, 1]),
      new Map(),
      CUTS,
    )
    expect(ratingStrength(scale, 3.5)).toEqual(['strong', 1])
    // 1 is the bottom 5%: strong against; 2 sits at 30%: weak against.
    expect(ratingStrength(scale, 1)).toEqual(['strong', -1])
    expect(ratingStrength(scale, 2)).toEqual(['weak', -1])
  })

  test('Feedback still moves the level read from the percentile', () => {
    // Age no longer does: the Decaimento weighs an old Nota instead (#173).
    const scale = ratingScale(ENTHUSIAST, new Map(), CUTS)
    expect(ratingStrength(scale, 5)).toEqual(['moderate', 1])
    expect(ratingStrength(scale, 5, true)).toEqual(['strong', 1])
  })
})

describe('the scale of a Pessoa with few Notas', () => {
  // A population where 4 sits at the 75th percentile and 5 at the 95th.
  const POPULATION = counts([5, 4, 4, 4, 3, 3, 3, 3, 3, 3])

  test('below the minimum, her Nota is read on the MovieLens population', () => {
    const guest = ratingScale(counts([4, 5, 5]), POPULATION, CUTS)
    expect(guest.source).toBe('population')
    // On her own three Notas, 4 would sit at 1/6: against.
    expect(ratingStrength(guest, 4)).toEqual(['moderate', 1])
    expect(ratingStrength(guest, 5)).toEqual(['strong', 1])
  })

  test('from the minimum on, her own Notas', () => {
    expect(ratingScale(ENTHUSIAST, POPULATION, CUTS).source).toBe('own')
  })

  test('with no population in the Catálogo, her own Notas, however few', () => {
    const guest = ratingScale(counts([4, 5, 5]), new Map(), CUTS)
    expect(guest.source).toBe('own')
    expect(ratingStrength(guest, 4)).toEqual(['moderate', -1])
  })
})

// Taste neighbors

// The ruler's part of the taste neighbours (#174): a percentile read back
// as a Nota on the Pessoa's scale, and the Força of what the neighbours
// say, by a fixed rule on how many, how much they agree and how much they
// share with her.

// Someone who gives 4 or more to almost everything: 2 is 0.05, 4 is 0.25,
// 4.5 is 0.5, 5 is 0.8.
const TASTE_NEIGHBORS_ENTHUSIAST = ratingScale(
  counts([5, 5, 5, 5, 4.5, 4.5, 4, 4, 4, 2]),
  new Map(),
  CUTS,
)

describe('the Nota at a percentile', () => {
  test('is the Nota of her scale with that percentile', () => {
    for (const rating of [2, 4, 4.5, 5])
      expect(
        ratingAtPercentile(
          TASTE_NEIGHBORS_ENTHUSIAST,
          ratingPercentile(TASTE_NEIGHBORS_ENTHUSIAST, rating),
        ),
      ).toBeCloseTo(rating)
  })

  test('between two Notas of her scale, lies on the line between them', () => {
    // Halfway from 4 (0.25) to 4.5 (0.5).
    expect(ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0.375)).toBeCloseTo(
      4.25,
    )
  })

  test('beyond her lowest or highest Nota, is that Nota', () => {
    expect(ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0)).toBe(2)
    expect(ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0.99)).toBe(5)
  })

  test('the same percentile is a lower Nota for whoever rates lower', () => {
    const harsh = ratingScale(
      counts([1, 2, 2, 3, 3, 3, 3.5, 3.5, 4, 5]),
      new Map(),
      CUTS,
    )
    expect(ratingAtPercentile(harsh, 0.5)).toBeLessThan(
      ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0.5)!,
    )
  })

  test('on an empty scale, there is none', () => {
    expect(
      ratingAtPercentile(ratingScale(new Map(), new Map(), CUTS), 0.5),
    ).toBeNull()
  })
})

describe('the Força of the taste neighbours', () => {
  test('is strong with many neighbours who agree and share much with her', () => {
    expect(tasteNeighborsStrength(10, 0.15, 30)).toBe('strong')
  })

  test('is moderate with fewer, or with less agreement or overlap', () => {
    expect(tasteNeighborsStrength(9, 0.1, 100)).toBe('moderate')
    expect(tasteNeighborsStrength(20, 0.2, 100)).toBe('moderate')
    expect(tasteNeighborsStrength(20, 0.1, 29)).toBe('moderate')
    expect(tasteNeighborsStrength(5, 0.25, 15)).toBe('moderate')
  })

  test('is weak from 3 neighbours on, whatever they agree or share', () => {
    expect(tasteNeighborsStrength(4, 0.05, 100)).toBe('weak')
    expect(tasteNeighborsStrength(20, 0.3, 100)).toBe('weak')
    expect(tasteNeighborsStrength(20, 0.1, 14)).toBe('weak')
    expect(tasteNeighborsStrength(3, 0.5, 1)).toBe('weak')
  })

  test('gives no Evidence below 3 neighbours', () => {
    expect(tasteNeighborsStrength(2, 0, 100)).toBeNull()
  })
})
