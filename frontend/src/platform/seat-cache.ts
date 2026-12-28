import type { SeatMap } from '@filmes/finder/cinema-schedules'

const capacity = 64
export type Observation = { id: string; map: SeatMap; expires: number }
const observations = new Map<string, Observation>()
const active = new Map<string, Promise<Observation>>()

let inFlight = 0

export async function observe(
  id: string,
  purchase: boolean,
  read: () => Promise<SeatMap>,
) {
  const kept = observations.get(id)
  observations.delete(id)
  if (!purchase) {
    if (kept && kept.expires > Date.now()) {
      observations.set(id, kept)
      return kept
    }
    const running = active.get(id)
    if (running) return running
  }
  if (inFlight >= capacity) {
    active.delete(id)
    console.warn('Cinema reader capacity exceeded')
    return null
  }
  const expires = Date.now() + 30_000
  const next = read().then((map) => ({ id, map, expires }))
  inFlight++
  active.set(id, next)
  try {
    const result = await next
    if (active.get(id) === next) {
      observations.set(id, result)
      if (observations.size > capacity)
        observations.delete(observations.keys().next().value!)
    }
    return result
  } finally {
    inFlight--
    if (active.get(id) === next) active.delete(id)
  }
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
