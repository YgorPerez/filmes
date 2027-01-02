export type PreparationWidth = 1 | 2 | 3
export type PreparationSample = {
  width: PreparationWidth
  peak: number
  started: number
  elapsedMs: number
  outcome: 'ready' | 'exhausted' | 'cancelled' | 'failed'
}

export type OpeningTurn = {
  acquire: () => Promise<void>
  release: () => void
  /** Waits for `other` without a preparation slot, and takes one again after
   * it. A width of 1 stays strictly one at a time. */
  leaveSlot: <A>(other: () => Promise<A>) => Promise<A>
}

type Schedule<C> = {
  width: PreparationWidth
  next?: (waiting: C[], active: C[], canWaitForRefill: boolean) => C | undefined
  /** One in-flight continuation, only while a probe leaves room. */
  refill?: (signal: AbortSignal) => Promise<C[] | undefined>
  /** Take the next untried batch only after active preparations finish. */
  fallback?: () => C | undefined
  awaitMore?: () => boolean
  /** Bound the wait for a refill when no preparation is active. */
  idleTimeoutMs?: () => number | undefined
  /** Keep a prepared lower resolution until preferred routes are exhausted. */
  preference?: { preferred: (file: C) => boolean; deadline: AbortSignal }
  observe?: (sample: PreparationSample) => void
}

/** Metadata never authorizes speculative opening. Only a usable prepared
 * source may bypass the preference window. */
export async function rankedRecovery<C, T>(
  candidates: readonly C[],
  signal: AbortSignal,
  probe: (
    candidate: C,
    signal: AbortSignal,
    turn: OpeningTurn,
  ) => Promise<T | null>,
  kind: 'metadata' | 'link' | 'ready',
  {
    width,
    next,
    observe,
    refill,
    fallback,
    awaitMore,
    idleTimeoutMs,
    preference,
  }: Schedule<C> = { width: 2 },
) {
  const stop = new AbortController()
  const work = AbortSignal.any([signal, stop.signal])
  const failed: C[] = []
  const clock = recoveryClock(signal, kind)
  const began = performance.now()
  const files = [...candidates]
  const waiting = [...files]
  let incoming: Promise<{ additions: C[] | undefined }> | undefined
  const pending = new Map<
    number,
    Promise<{ index: number; result: T | null }>
  >()
  // Queue only entries that have a usable link. Keep the opening turn
  // through verification so a winner never opens a second link.
  const turns = new Map<number, PromiseWithResolvers<void>>()
  function release(index: number) {
    if (turns.delete(index)) turns.values().next().value?.resolve()
  }
  // Probes that wait for something else, and the ones of them that want a
  // slot back, which go before a new probe.
  const away = new Set<number>()
  const returning = new Map<number, () => void>()
  let left = Promise.withResolvers<'left'>()
  const active = () => [...pending.keys()].filter((i) => !away.has(i))
  const hasRoom = () => active().length + returning.size < width
  function giveBack() {
    for (const [index, resume] of returning) {
      if (active().length >= width) return
      returning.delete(index)
      away.delete(index)
      resume()
    }
  }
  async function leaveSlot<A>(index: number, other: () => Promise<A>) {
    if (width === 1) return other()
    away.add(index)
    left.resolve('left')
    try {
      return await other()
    } finally {
      // Once the search is over nobody gives a slot back.
      if (!work.aborted) {
        const back = Promise.withResolvers<void>()
        returning.set(index, back.resolve)
        giveBack()
        await back.promise
      }
    }
  }
  let started = 0
  let peak = 0
  let best: { index: number; result: T } | undefined
  let reserve: { index: number; result: T } | undefined
  let grace: Promise<null> | undefined
  let idle: Promise<null> | undefined
  let idleExpired = false
  let outcome: PreparationSample['outcome'] = 'failed'
  function fill() {
    // A refused lower probe must not start a download for an HD file
    // whose inventory lookup is still outstanding.
    if (
      !reserve &&
      !(idleExpired && refill) &&
      !pending.size &&
      !waiting.length &&
      fallback
    ) {
      const file = fallback()
      if (file !== undefined) {
        files.push(file)
        waiting.push(file)
      }
    }
    while (hasRoom() && waiting.length) {
      work.throwIfAborted()
      const file = next
        ? next(
            waiting,
            active().map((i) => files[i]!),
            !!refill && !idleExpired,
          )
        : waiting[0]
      if (file === undefined) break
      // Keep a slot for HD and avoid waiting on redundant lower probes.
      if (
        idleExpired &&
        preference &&
        !preference.preferred(file) &&
        (reserve || (refill && pending.size))
      )
        break
      waiting.splice(waiting.indexOf(file), 1)
      const index = files.indexOf(file)
      function acquire() {
        work.throwIfAborted()
        const queued = turns.get(index)
        if (queued) return queued.promise
        const request = Promise.withResolvers<void>()
        turns.set(index, request)
        if (turns.size === 1) request.resolve()
        return request.promise
      }
      pending.set(
        index,
        probe(file, work, {
          acquire,
          release: () => release(index),
          leaveSlot: (other) => leaveSlot(index, other),
        }).then((result) => ({ index, result })),
      )
      started++
      peak = Math.max(peak, active().length)
    }
  }
  try {
    fill()
    while (
      pending.size ||
      (refill && (idleExpired || waiting.length || awaitMore?.()))
    ) {
      const order = [...pending.keys()].sort((a, b) => a - b)
      const reads = order.map((i) => pending.get(i)!)
      if (refill && hasRoom() && !incoming)
        incoming = refill(work).then((additions) => ({ additions }))
      // Share one deadline across replies. Once a probe starts, its own
      // budget applies even if the idle deadline passes.
      if (!pending.size && !idle) {
        const ms = idleTimeoutMs?.()
        if (ms !== undefined) idle = clock.idle(ms)
      }
      const answer = await Promise.race([
        ...(!idleExpired && !pending.size && idle ? [idle] : []),
        ...(incoming ? [incoming] : []),
        ...reads,
        left.promise,
        clock.cancelled,
        ...(grace ? [grace] : []),
      ]).catch((error: unknown) => {
        if (reserve && preference?.deadline.aborted && signal.aborted)
          return null
        throw error
      })
      if (reserve && preference?.deadline.aborted) break
      signal.throwIfAborted()
      if (!answer) {
        // The idle deadline releases lower-ranked files held for a refill.
        if (pending.size || !waiting.length) break
        // A late inventory reply can still win while that probe runs.
        idleExpired = true
        fill()
        continue
      }
      if (answer === 'left') {
        left = Promise.withResolvers()
        fill()
        continue
      }
      if ('additions' in answer) {
        incoming = undefined
        if (!answer.additions) {
          refill = undefined
          if (waiting.length || idleExpired) fill()
        } else {
          files.push(...answer.additions)
          waiting.push(...answer.additions)
          fill()
        }
        continue
      }
      const { index, result } = answer
      pending.delete(index)
      away.delete(index)
      giveBack()
      if (result === null) failed.push(files[index]!)
      else if (
        idleExpired &&
        preference &&
        !preference.preferred(files[index]!)
      ) {
        reserve ??= { index, result }
      } else if (!best || index < best.index) best = { index, result }
      if (!best) {
        release(index)
        fill()
        continue
      }
      if (kind === 'ready' || ![...pending.keys()].some((i) => i < best!.index))
        break
      grace ??= clock.grace()
    }
    best ??= reserve
    outcome = best ? 'ready' : 'exhausted'
    if (!best) return { candidate: undefined, result: undefined, failed }
    return { candidate: files[best.index]!, result: best.result, failed }
  } finally {
    clock.dispose()
    stop.abort()
    for (const turn of turns.values()) turn.resolve()
    for (const resume of returning.values()) resume()
    observe?.({
      width,
      peak,
      started,
      elapsedMs: performance.now() - began,
      outcome: signal.aborted && outcome !== 'ready' ? 'cancelled' : outcome,
    })
  }
}

function recoveryClock(
  signal: AbortSignal,
  kind: 'metadata' | 'link' | 'ready',
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined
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
    idle(ms: number) {
      return new Promise<null>((resolve) => {
        idleTimer = setTimeout(() => resolve(null), ms)
      })
    },
    grace() {
      clearTimeout(budget)
      const grace = Promise.withResolvers<null>()
      if (kind === 'link') timer = setTimeout(() => grace.resolve(null), 5000)
      return grace.promise
    },
    dispose() {
      clearTimeout(budget)
      clearTimeout(timer)
      clearTimeout(idleTimer)
      signal.removeEventListener('abort', cancel)
    },
  }
}
