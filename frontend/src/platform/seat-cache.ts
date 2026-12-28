import type { Deadline } from './seat-comparison'
import { enqueue } from './seat-queue'
import type { SeatMap } from '@filmes/finder/cinema-schedules'

const capacity = 64
export type Observation = { id: string; map: SeatMap; expires: number }
const observations = new Map<string, Observation>()

export function observe(
  id: string,
  purchase: boolean,
  deadline: Deadline,
  read: (signal: AbortSignal) => Promise<SeatMap>,
) {
  const kept = observations.get(id)
  observations.delete(id)
  if (!purchase && kept && kept.expires > Date.now()) {
    observations.set(id, kept)
    return kept
  }
  return enqueue(id, purchase, deadline, async (readerSignal, isLatest) => {
    const expires = Date.now() + 30_000
    const result = { id, map: await read(readerSignal), expires }
    if (isLatest()) {
      observations.set(id, result)
      if (observations.size > capacity)
        observations.delete(observations.keys().next().value!)
    }
    return result
  })
}

// A checkout can supersede an earlier read even while the rest of its batch finishes.
export function remaining(result: Observation | null, start: number) {
  if (!result || observations.get(result.id) !== result) return null
  if (result.expires <= Date.now()) return null
  // Both sides measure from request start to avoid relying on synchronized clocks.
  return {
    ...result.map,
    remainingMs: Math.min(30_000, result.expires - start),
  }
}
