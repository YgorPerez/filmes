import type { StatsReads } from './stats-reads.ts'
import { statsVisit, type StatsVisit } from './stats-visit.ts'

/** The visit of each screen, for as long as the app keeps the screen to come back to. */
const visits = new WeakMap<object, StatsVisit>()

/** The visit `place` had when she left it for a title, or a new one. */
export function keptVisit(
  place: object | undefined,
  reads: () => StatsReads,
): StatsVisit {
  const visit = (place && visits.get(place)) ?? statsVisit(reads())
  if (place) visits.set(place, visit)
  return visit
}
