/** Only safe reads belong in probe. A metadata result reserves its place
 * but can never start the grace period or authorize speculative opening. */
export async function rankedRecovery<C, T>(
  candidates: readonly C[],
  signal: AbortSignal,
  probe: (candidate: C, signal: AbortSignal) => Promise<T | null>,
  kind: 'metadata' | 'link',
) {
  const stop = new AbortController()
  const work = AbortSignal.any([signal, stop.signal])
  const { pending, fill } = probeQueue(candidates, work, probe)
  const failed: C[] = []
  const clock = recoveryClock(signal, kind)
  try {
    fill()
    while (pending.size) {
      const { index, result } = await Promise.race([
        ...pending.values(),
        clock.cancelled,
      ])
      signal.throwIfAborted()
      pending.delete(index)
      if (result === null) {
        failed.push(candidates[index]!)
        fill()
        continue
      }
      const winner = { candidate: candidates[index]!, result, failed }
      const preferred = pending.entries().next().value
      if (!preferred || preferred[0] > index) return winner
      const earlier = await Promise.race([
        preferred[1],
        clock.grace(),
        clock.cancelled,
      ])
      signal.throwIfAborted()
      if (!earlier) return winner
      const candidate = candidates[earlier.index]!
      if (earlier.result === null) {
        failed.push(candidate)
        return winner
      }
      return { candidate, result: earlier.result, failed }
    }
    return { candidate: undefined, result: undefined, failed }
  } finally {
    clock.dispose()
    stop.abort()
  }
}

function probeQueue<C, T>(
  candidates: readonly C[],
  work: AbortSignal,
  probe: (candidate: C, signal: AbortSignal) => Promise<T | null>,
) {
  let next = 0
  const pending = new Map<
    number,
    Promise<{ index: number; result: T | null }>
  >()
  // Insertion order is recommendation order, even after refilling a slot.
  const fill = () => {
    while (pending.size < 2 && next < candidates.length) {
      const index = next++
      pending.set(
        index,
        probe(candidates[index]!, work).then((result) => ({ index, result })),
      )
    }
  }
  return { pending, fill }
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
