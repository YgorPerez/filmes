// What the tag Restrições removed (#537): the films a tag Restrição or a
// Veto by tag group took out, among those that would otherwise reach the
// first `[constraints] on_demand_reach` places, each with the tag that took
// it. The version stores them, so the Cartaz can bring one back.

import type { TagRemoval } from './constraints.ts'

/** A film a tag Restrição removed from the top. */
export interface RemovedFilm extends TagRemoval {
  readonly filmId: string
}

/** The removed films that would reach the first `reach` places: `ordered`
 * (the films that passed) and `removed` (the same order over the films
 * taken out) merged by `compare`. */
export const removedInReach = <A extends { readonly id: string }>(
  ordered: ReadonlyArray<A>,
  removed: ReadonlyArray<A>,
  reach: number,
  by: ReadonlyMap<string, TagRemoval>,
  compare: (a: A, b: A) => number,
): ReadonlyArray<RemovedFilm> => {
  const out = new Set(removed)
  return [...ordered, ...removed]
    .toSorted(compare)
    .slice(0, reach)
    .filter((item) => out.has(item))
    .flatMap((item) => {
      const removal = by.get(item.id)
      return removal === undefined ? [] : [{ filmId: item.id, ...removal }]
    })
}
