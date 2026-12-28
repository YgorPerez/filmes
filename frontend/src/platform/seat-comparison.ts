import type { SeatMap } from '@filmes/finder/cinema-schedules'
import { seatBatchSize } from '#/content/seat-checks'

// One shared deadline includes resolving the schedules and every map.
// Keep each result in the order requested, even if a slower read times out.
export async function compareSeatMaps(
  ids: string[],
  read: (id: string, signal: AbortSignal) => Promise<SeatMap | null>,
) {
  const selected = [...new Set(ids)].slice(0, seatBatchSize)
  const results = selected.map<SeatMap | null>(() => null)
  const queue = selected.entries()
  const { resolve, promise } = Promise.withResolvers<void>()
  const controller = new AbortController()
  const timer = setTimeout(() => {
    console.warn('Cinema comparison timed out')
    controller.abort()
    resolve()
  }, 18000)
  async function worker() {
    for (const [index, id] of queue) {
      const map = await read(id, controller.signal)
      if (controller.signal.aborted) return
      results[index] = map
    }
  }
  try {
    await Promise.race([promise, Promise.all([worker(), worker()])])
    return results
  } finally {
    clearTimeout(timer)
  }
}
