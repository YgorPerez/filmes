export type PreparationWidth = 1 | 2 | 3
export type PreparationSample = {
  width: PreparationWidth
  peak: number
  started: number
  elapsedMs: number
  outcome: 'ready' | 'exhausted' | 'cancelled' | 'failed'
}

/** The best of `candidates` that answers the probe, a few at once. Metadata
 * never authorizes speculative opening: what opens files side by side is
 * `raceOffers`. */
export async function rankedRecovery<C, T>(
  candidates: readonly C[],
  signal: AbortSignal,
  probe: (candidate: C, signal: AbortSignal) => Promise<T | null>,
  kind: 'metadata' | 'link',
  { width }: { width: PreparationWidth } = { width: 2 },
) {
  const stop = new AbortController()
  const work = AbortSignal.any([signal, stop.signal])
  const failed: C[] = []
  const clock = recoveryClock(signal, kind)
  const waiting = [...candidates]
  const pending = new Map<
    number,
    Promise<{ index: number; result: T | null }>
  >()
  let best: { index: number; result: T } | undefined
  let grace: Promise<null> | undefined
  function fill() {
    while (pending.size < width && waiting.length) {
      work.throwIfAborted()
      const file = waiting.shift()!
      const index = candidates.indexOf(file)
      pending.set(
        index,
        probe(file, work).then((result) => ({ index, result })),
      )
    }
  }
  try {
    fill()
    while (pending.size) {
      const order = [...pending.keys()].sort((a, b) => a - b)
      const reads = order.map((i) => pending.get(i)!)
      const answer = await Promise.race([
        ...reads,
        clock.cancelled,
        ...(grace ? [grace] : []),
      ])
      signal.throwIfAborted()
      if (!answer) break
      const { index, result } = answer
      pending.delete(index)
      if (result === null) failed.push(candidates[index]!)
      else if (!best || index < best.index) best = { index, result }
      if (!best) {
        fill()
        continue
      }
      if (![...pending.keys()].some((i) => i < best!.index)) break
      grace ??= clock.grace()
    }
    if (!best) return { candidate: undefined, result: undefined, failed }
    return { candidate: candidates[best.index]!, result: best.result, failed }
  } finally {
    clock.dispose()
    stop.abort()
  }
}

function recoveryClock(signal: AbortSignal, kind: 'metadata' | 'link') {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancelled = Promise.withResolvers<never>()
  const cancel = () => cancelled.reject(signal.reason)
  signal.throwIfAborted()
  signal.addEventListener('abort', cancel, { once: true })
  // The search budget ends once an authorized link is ready. External
  // cancellation still applies throughout the full preference window.
  const budget =
    kind === 'link'
      ? setTimeout(() => cancelled.reject(new Error('Search expired')), 45000)
      : undefined
  return {
    cancelled: cancelled.promise,
    grace() {
      clearTimeout(budget)
      const grace = Promise.withResolvers<null>()
      if (kind === 'link') timer = setTimeout(() => grace.resolve(null), 5000)
      return grace.promise
    },
    dispose() {
      clearTimeout(budget)
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    },
  }
}
