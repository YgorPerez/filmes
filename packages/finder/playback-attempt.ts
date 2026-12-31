import { EPISODE_IDLE_MS, SLOW_START_MS } from './playback-outcome.ts'
import { CONVERSION_MS } from './playback-recovery.ts'

export const PROBE_LIMIT = 3

/** One foreground file and at most one paused challenger. The web can
 * offer a growing list. A receiver borrows one resolution at a time and
 * returns null when it must keep that file for normal recovery. */
type Attempt<C, T, F> = {
  episode?: {
    elapsed: () => number
    foregroundUhd: boolean
    uhd: (file: C) => boolean
  }
  next: (
    stop: AbortController,
  ) => readonly C[] | undefined | Promise<readonly C[] | null | undefined>
  key: (file: C) => string | number
  prepare: (file: C, signal: AbortSignal) => Promise<T | undefined>
  rejected: (file: C, error: unknown) => boolean
  /** A paused candidate can learn its final duration while waiting for UHD. */
  refusal?: (value: T) => Error | undefined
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
  // Episodes exhaust the distinct routes, still one challenger at a time.
  // Conversion and post-start recovery keep their own three-probe budget.
  const { episode } = adapter
  let remaining = episode ? Infinity : PROBE_LIMIT
  let held: { file: C; value: T } | undefined

  function promote(value: T) {
    clearTimeout(timer)
    const waiting = held
    held = undefined
    if (waiting) {
      const error = adapter.refusal?.(value)
      if (error) {
        adapter.discard?.(value)
        if (!adapter.rejected(waiting.file, error)) return exhausted()
        phase = 'waiting'
        void available()
        return
      }
    }
    phase = 'done'
    adapter.won(value, failure?.reason)
  }

  function prepared(file: C, value: T) {
    if (stop.signal.aborted) return adapter.discard?.(value)
    if (episode?.foregroundUhd && !failure && !episode.uhd(file)) {
      const left = SLOW_START_MS - episode.elapsed()
      if (left > 0) {
        held = { file, value }
        timer = setTimeout(() => promote(value), left)
        return
      }
    }
    promote(value)
  }

  function cancel() {
    clearTimeout(timer)
    phase = 'done'
    stop.abort()
    if (held) adapter.discard?.(held.value)
    held = undefined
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
    if (episode && episode.elapsed() < SLOW_START_MS)
      queue.sort((a, b) => Number(episode.uhd(b)) - Number(episode.uhd(a)))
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
      return prepared(file, value)
    }
    if (!signal.aborted) exhausted()
  }

  function arm(delay: number) {
    clearTimeout(timer)
    timer = setTimeout(
      () => {
        phase = 'waiting'
        void available()
      },
      Math.max(0, delay),
    )
  }

  if (episode) arm(EPISODE_IDLE_MS - episode.elapsed())
  let buffered = 0
  return {
    progress(end: number) {
      if (!episode || phase !== 'opening' || !(end > buffered)) return
      buffered = end
      arm(EPISODE_IDLE_MS)
    },
    probe() {
      if (phase !== 'opening') return
      clearTimeout(timer)
      phase = 'waiting'
      return available()
    },
    converting(on: boolean) {
      if (episode) return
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
    ready(confirmed = true) {
      if (episode && !confirmed) return
      if (phase === 'done' || phase === 'playing' || failure) return
      cancel()
      phase = 'playing'
      adapter.playing()
    },
    // Keep the pending resolution when the foreground fails. Starting
    // normal recovery now would ask for the same file twice.
    failed(reason: F, recover: () => void | Promise<void>) {
      if (phase === 'probing') {
        failure ??= { reason, recover }
        if (held) promote(held.value)
      } else if (phase !== 'done') {
        cancel()
        return recover()
      }
    },
  }
}
