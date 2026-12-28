import type { Deadline } from './seat-comparison'
import { enqueue } from './seat-queue'
import type { SeatMap } from '@filmes/finder/cinema-schedules'

const capacity = 64
export type Observation = {
  id: string
  map: SeatMap | null
  observed: number
  expires: number
}
const observations = new Map<string, Observation>()

const demand = new Map<string, number[]>()

function remember<T>(entries: Map<string, T>, id: string, value: T) {
  entries.delete(id)
  entries.set(id, value)
  if (entries.size > capacity) entries.delete(entries.keys().next().value!)
}

function lifetime(id: string) {
  return demand.get(id)?.length === 3 ? 10_000 : 30_000
}

export function observe(
  id: string,
  purchase: boolean,
  deadline: Deadline,
  read: (signal: AbortSignal) => Promise<SeatMap | null>,
) {
  const now = Date.now()
  const recent = (demand.get(id) ?? []).filter((time) => time > now - 30_000)
  remember(demand, id, [...recent.slice(-2), now])
  const kept = observations.get(id)
  observations.delete(id)
  if (!purchase) {
    if (kept?.map)
      kept.expires = Math.min(kept.expires, kept.observed + lifetime(id))
    if (kept && kept.expires > now) {
      observations.set(id, kept)
      return kept
    }
  }
  return enqueue(id, purchase, deadline, async (readerSignal, isLatest) => {
    const map = await read(readerSignal)
    const observed = Date.now()
    const expires = observed + (map ? lifetime(id) : 5000)
    const result = { id, map, observed, expires }
    if (isLatest()) remember(observations, id, result)
    return result
  })
}

// A checkout can supersede an earlier read even while the rest of its batch finishes.
export function remaining(result: Observation | null, start: number) {
  if (!result || observations.get(result.id) !== result) return null
  if (result.expires <= Date.now()) return null
  // Both sides measure from request start to avoid relying on synchronized clocks.
  if (!result.map)
    return { temporary: true as const, remainingMs: result.expires - start }
  return {
    ...result.map,
    remainingMs: Math.min(30_000, result.expires - start),
  }
}
