// The Aposta [bet] (#178): one place of the Recomendação, `[bet] position`,
// goes to a Candidate the Regra left out, with a good Nota prevista and
// little Evidence: what the taste neighbours like and nobody knows yet.
//
// Thompson sampling over the prediction's uncertainty: each Presente with
// a Nota prevista draws a Nota from Normal(value, deviation / √raters),
// and the film with the largest mean draw wins. A sure prediction draws
// its own value; an uncertain one sometimes beats a better sure one. The
// draws come from a hash of the seed (the Session id), the film and the
// Presente, so redoing a Session draws the same, and a film leaving does
// not change the others' draws.

import { createHash } from 'node:crypto'
import { pySum } from '../compat/number.ts'
import { makeEvidence, type Evidence } from '../evidence/Evidence.ts'
import { guessStrength } from '../evidence/ruler.ts'
import type { Weights } from '../runtime/Weights.ts'
import {
  predictionConfidence,
  type ConfidenceWeights,
} from './prediction-confidence.ts'
import type { BetRecord } from '../sessions/bet-record.ts'
import { NEUTRAL_UTILITY } from './rule.ts'
import { RECENT_SWAPS_TABLE } from './signals/recent-swaps.ts'
import { TASTE_NEIGHBORS_TABLE } from './signals/taste-neighbors.ts'

export const CAUTIOUS_BET_REASON =
  'As últimas Apostas não agradaram, então esta precisou de uma nota prevista mais alta.'

export const cautiousBetLine = (filmId: string): Evidence =>
  makeEvidence({
    person: null,
    filmId,
    text: CAUTIOUS_BET_REASON,
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
    countsAsFact: false,
  })

/** What a Presente's Nota prevista says about a film, for the draw. */
export interface BetOdds {
  /** 1 to 10. */
  readonly value: number
  /** The standard deviation among the neighbours, 1 to 10. */
  readonly deviation: number
  /** How many neighbours rated it. */
  readonly raters: number
}

/** A film that may be the bet: the odds of each Presente with a Nota
 * prevista. */
export interface BetCandidate {
  readonly id: string
  readonly odds: ReadonlyMap<string, BetOdds>
}

const mean = (values: ReadonlyArray<number>): number =>
  pySum(values) / values.length

/** Two uniforms in (0, 1) from 48 bits each of the key's SHA-256. */
const uniforms = (key: string): readonly [number, number] => {
  const hash = createHash('sha256').update(key).digest()
  const unit = (offset: number) => (hash.readUIntBE(offset, 6) + 0.5) / 2 ** 48
  return [unit(0), unit(6)]
}

/** A standard normal draw for one film and Presente (Box–Muller). */
const normal = (seed: string, filmId: string, person: string): number => {
  const [u, v] = uniforms(`${seed}\u0000${filmId}\u0000${person}`)
  return standardNormal(u, v)
}

const standardNormal = (u: number, v: number): number =>
  Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)

/** The Presentes with history decide the group's bet (#525): each needs
 * a posterior mean of at least `min_success_rate`, and `stop_failures`
 * failures with no hit stop it. Presentes without history do not vote;
 * with nobody having history, the bet is offered. The floors move for
 * each Presente: up when her posterior mean has fallen below the prior
 * mean, down when it has risen. */
export const betPolicy = (
  attendees: ReadonlyArray<string>,
  records: ReadonlyMap<string, BetRecord>,
  weights: Weights['bet'],
) => {
  const floors = new Map<string, number>()
  const { prior_successes, prior_failures } = weights
  const priorMean = prior_successes / (prior_successes + prior_failures)
  let offer = true
  for (const person of attendees) {
    const record = records.get(person)
    if (record === undefined) continue
    const a = prior_successes + record.successes
    const posteriorMean = a / (a + prior_failures + record.failures)
    const floor = betFloor(posteriorMean, priorMean, weights)
    if (floor !== undefined) floors.set(person, floor)
    if (
      posteriorMean < weights.min_success_rate ||
      (record.hits === 0 && record.misses >= weights.stop_failures)
    )
      offer = false
  }
  return { offer, floors }
}

/** The Presente's own minimum Nota prevista, when her record moved it. */
const betFloor = (
  posteriorMean: number,
  priorMean: number,
  weights: Weights['bet'],
): number | undefined => {
  const { min_predicted, min_predicted_floor, max_predicted_increase } = weights
  if (posteriorMean < priorMean)
    return (
      min_predicted + max_predicted_increase * (1 - posteriorMean / priorMean)
    )
  if (posteriorMean > priorMean && min_predicted > min_predicted_floor)
    return Math.max(
      min_predicted_floor,
      min_predicted -
        (max_predicted_increase * (posteriorMean - priorMean)) /
          (1 - priorMean),
    )
  return undefined
}

/** Whether the candidate's mean Nota prevista reaches `minPredicted`,
 * with each Presente's floor from the Histórico de apostas. */
const reachesMinimum =
  (minPredicted: number, floors: ReadonlyMap<string, number>) =>
  (candidate: BetCandidate): boolean => {
    const odds = [...candidate.odds]
    if (odds.length === 0) return false
    const minimum = (person: string) => floors.get(person) ?? minPredicted
    // Relax the original group average by the minimums that went down.
    // A minimum that went up is still a requirement for that Presente.
    return (
      mean(odds.map(([, o]) => o.value)) >=
        minPredicted +
          mean(
            odds.map(([person]) => Math.min(0, minimum(person) - minPredicted)),
          ) &&
      odds.every(
        ([person, o]) =>
          minimum(person) <= minPredicted || o.value >= minimum(person),
      )
    )
  }

/** The films whose mean Nota prevista reaches `minPredicted`, by their
 * draw, the largest first; on a tie, by id. */
export const drawBets = (
  seed: string,
  candidates: ReadonlyArray<BetCandidate>,
  minPredicted: number,
  floors: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<string> =>
  candidates
    .filter(reachesMinimum(minPredicted, floors))
    .map((c) => ({
      id: c.id,
      draw: mean(
        [...c.odds].map(
          ([person, o]) =>
            o.value +
            (o.deviation / Math.sqrt(o.raters)) * normal(seed, c.id, person),
        ),
      ),
    }))
    .toSorted((a, b) => b.draw - a.draw || (a.id < b.id ? -1 : 1))
    .map((c) => c.id)

/** The best Apostas, for the Aposta shelf (#653): the films whose mean
 * Nota prevista reaches `minPredicted`, by the mean of its safe scores
 * (#1702: each prediction less its doubt), the highest first; on a tie,
 * by id. No draw. */
export const bestBets = (
  candidates: ReadonlyArray<BetCandidate>,
  minPredicted: number,
  confidence: ConfidenceWeights,
  floors: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<string> =>
  candidates
    .filter(reachesMinimum(minPredicted, floors))
    .map((c) => ({
      id: c.id,
      value: mean(
        [...c.odds].map(([, o]) => predictionConfidence(o, confidence).safe),
      ),
    }))
    .toSorted((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))
    .map((c) => c.id)

/** Little Evidence: no Presente saw the film, none has a utility below
 * the neutral one, and the Presentes have at most `max_facts` Facts on it
 * apart from the taste neighbours' own line. */
export const hasLittleEvidence = (
  evidence: ReadonlyArray<Evidence>,
  utilities: ReadonlyMap<string, number | null>,
  weights: Pick<Weights, 'bet'>,
): boolean => {
  if (evidence.some((e) => e.seen)) return false
  if ([...utilities.values()].some((u) => u !== null && u < NEUTRAL_UTILITY))
    return false
  const facts = evidence.filter(
    (e) =>
      e.kind !== 'guess' &&
      e.countsAsFact &&
      !e.factId?.startsWith(`${TASTE_NEIGHBORS_TABLE}:`),
  )
  return facts.length <= weights.bet.max_facts
}

/** The Aposta skips a film Trocado in a recent Session (#522): its film
 * lines carry the Trocado recente. */
export const swappedRecently = (filmLines: ReadonlyArray<Evidence>): boolean =>
  filmLines.some((e) => e.factId?.startsWith(`${RECENT_SWAPS_TABLE}:`))
