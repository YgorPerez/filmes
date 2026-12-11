// A Presente's individual utility of a film, from 0 to 1, or unknown (null)
// with no Evidence backed by a Fact (`recomendacao/utilidade.py`).
//
// Every Evidence counts, with diminishing returns (#997): sorted by
// magnitude, the i-th contribution weighs `[utility] decay` to the power
// i − 1, so the strongest counts whole and each one after counts less. The
// sum never passes the strongest × 1 / (1 − decay), so someone with a
// thousand Notas does not saturate at 1. A Já visto [seen] is outside the
// decay and always counts whole.
// One count per elo (#1535): the Evidências through the same elo (the
// entity and the predicate: "deu 10 a A, também com X", "disse que ama B,
// também com X" and "com X no elenco, como 2 filmes...") are one count,
// the strongest whole and each other at `[utility] same_link_weight` of
// its contribution. The decay runs over the counts, as before.
// The Já visto signal gives it a base of 0 (#996): it is a Fact that adds
// nothing, so the utility is the one the film would have if she had not
// seen it.

import { pyExp } from '../compat/exp.ts'
import { pySum } from '../compat/number.ts'
import { contribution, type Evidence } from '../evidence/Evidence.ts'
import type { Weights } from '../runtime/Weights.ts'

/** Larger magnitude first; equal ones keep their order (Python's stable
 * `sorted(key=abs, reverse=True)`). */
const byMagnitude = (a: number, b: number): number =>
  Math.abs(a) > Math.abs(b) ? -1 : Math.abs(a) < Math.abs(b) ? 1 : 0

/** Each Evidence's contribution, those through the same elo summed into
 * one count: the strongest whole, the others at `same_link_weight`. A
 * count stands where its strongest Evidence stood. */
const linkCounts = (
  evidence: ReadonlyArray<Evidence>,
  weights: Pick<Weights, 'strength' | 'utility'>,
): number[] => {
  const ranked = evidence
    .map((e) => ({ link: e.link, value: contribution(e, weights) }))
    .sort((a, b) => byMagnitude(a.value, b.value))
  const counts: number[] = []
  const atLink = new Map<string, number>()
  for (const { link, value } of ranked) {
    const at = link === null ? undefined : atLink.get(link)
    if (at === undefined) {
      if (link !== null) atLink.set(link, counts.length)
      counts.push(value)
    } else counts[at] = counts[at]! + value * weights.utility.same_link_weight
  }
  return counts
}

/** The utility of a Presente's Evidence on one film: the sigmoid
 * `1 / (1 + exp(-k × sum))`, or `null` when only guesses back it. */
export const individualUtility = (
  evidence: ReadonlyArray<Evidence>,
  weights: Pick<Weights, 'strength' | 'utility'>,
): number | null => {
  const withFact = evidence.filter((e) => e.kind !== 'guess')
  if (withFact.length === 0) return null
  const decayed = linkCounts(
    withFact.filter((e) => !e.seen),
    weights,
  )
    .sort(byMagnitude)
    .map((c, i) => (i === 0 ? c : c * weights.utility.decay ** i))
  const sum =
    pySum(decayed) +
    pySum(withFact.filter((e) => e.seen).map((e) => contribution(e, weights)))
  return 1 / (1 + pyExp(-weights.utility.k * sum))
}
