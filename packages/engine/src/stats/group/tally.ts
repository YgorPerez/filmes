// Counts, the most first.

import { compareTuple } from '../../compat/compare.ts'

export interface StatsCount {
  readonly name: string
  readonly count: number
}

/** How many times each name came, the most first, then by name. */
export const tally = (names: ReadonlyArray<string>): StatsCount[] => {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => compareTuple([-a.count, a.name], [-b.count, b.name]))
}
