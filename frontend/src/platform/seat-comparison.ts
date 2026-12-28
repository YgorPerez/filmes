import { seatBatchSize, seatComparisonTimeout } from '#/content/seat-checks'

export type Deadline = { signal: AbortSignal; expired: () => boolean }

// One shared deadline includes resolving the schedules and every map.
// Keep each result in the order requested, even if a slower read times out.
export async function compareSeatMaps<T>(
  ids: string[],
  read: (id: string, deadline: Deadline) => Promise<T | null>,
) {
  const selected = [...new Set(ids)].slice(0, seatBatchSize)
  const results = selected.map<T | null>(() => null)
  const queue = selected.entries()
  const { resolve, promise } = Promise.withResolvers<void>()
  const controller = new AbortController()
  const end = Date.now() + seatComparisonTimeout
  function expire() {
    if (controller.signal.aborted) return
    console.warn('Cinema comparison timed out')
    controller.abort()
    resolve()
  }
  const timer = setTimeout(expire, seatComparisonTimeout)
  const deadline = {
    signal: controller.signal,
    expired() {
      if (Date.now() >= end) expire()
      return controller.signal.aborted
    },
  }
  async function worker() {
    for (const [index, id] of queue) {
      if (deadline.expired()) return
      const map = await read(id, deadline)
      if (deadline.expired()) return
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
