import { CONVERSION_MS } from './playback-recovery.ts'

export const PROBE_LIMIT = 3

/** One foreground file and at most one paused challenger. The web can
 * offer a growing list. A receiver borrows one resolution at a time and
 * returns null when it must keep that file for normal recovery. */
type Attempt<C, T, F> = {
  next: (
    stop: AbortController,
  ) => readonly C[] | undefined | Promise<readonly C[] | null | undefined>
  key: (file: C) => string | number
  prepare: (file: C, signal: AbortSignal) => Promise<T | undefined>
  rejected: (file: C, error: unknown) => boolean
  discard?: (value: T) => void
  idle?: () => void
  won: (value: T, failure?: F) => void
  playing: () => void
}

export function playbackAttempt<C, T, F>(adapter: Attempt<C, T, F>) {
  const stop = new AbortController()
  const seen = new Set<string | number>()
  const queue: C[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let phase: 'opening' | 'waiting' | 'probing' | 'playing' | 'done' = 'opening'
  let failure: { reason: F; recover: () => void | Promise<void> } | undefined
  // Bound speculative work separately from normal foreground recovery.
  let remaining = PROBE_LIMIT

  function cancel() {
    clearTimeout(timer)
    phase = 'done'
    stop.abort()
  }

  function exhausted() {
    phase = 'waiting'
    adapter.idle?.()
    if (failure !== undefined) {
      cancel()
      void failure.recover()
    }
  }

  async function next() {
    if (queue.length) return queue.shift()
    const batch = await adapter.next(stop)
    if (!batch) return batch
    for (const file of batch) {
      const key = adapter.key(file)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push(file)
      if (queue.length === remaining) break
    }
    return queue.shift()
  }

  async function available() {
    if (phase !== 'waiting') return
    phase = 'probing'
    const { signal } = stop
    while (!signal.aborted && remaining > 0) {
      const file = await next()
      if (signal.aborted) return
      if (file === undefined) return exhausted()
      remaining--
      if (file === null) continue
      let value: T | undefined
      try {
        value = await adapter.prepare(file, signal)
      } catch (error) {
        // Cancelling a superseded probe can reject its pending media read.
        if (signal.aborted) return
        if (!adapter.rejected(file, error)) return exhausted()
        continue
      }
      if (value === undefined) continue
      if (signal.aborted) return adapter.discard?.(value)
      phase = 'done'
      return adapter.won(value, failure?.reason)
    }
    if (!signal.aborted) exhausted()
  }

  return {
    probe() {
      if (phase !== 'opening') return
      phase = 'waiting'
      return available()
    },
    converting(on: boolean) {
      if (phase !== 'opening') return
      if (!on) {
        clearTimeout(timer)
        timer = undefined
      } else {
        timer ??= setTimeout(() => {
          phase = 'waiting'
          void available()
        }, CONVERSION_MS)
      }
    },
    available,
    cancel,
    ready() {
      if (phase === 'done' || phase === 'playing' || failure) return
      clearTimeout(timer)
      phase = 'playing'
      stop.abort()
      adapter.playing()
    },
    // Keep the pending resolution when the foreground fails. Starting
    // normal recovery now would ask for the same file twice.
    failed(reason: F, recover: () => void | Promise<void>) {
      if (phase === 'probing') failure ??= { reason, recover }
      else if (phase !== 'done') {
        cancel()
        return recover()
      }
    },
  }
}
