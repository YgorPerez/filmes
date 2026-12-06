// Wrong attempts per client, in memory: after `max` wrong ones within
// `windowMs`, the client waits `waitMs` from the last of them. A restart
// forgets them, which is fine for a brute-force brake. Server only.

export type AttemptLimit = {
  /** Whether `client` must wait before trying again. */
  readonly waiting: (client: string, now: number) => boolean
  /** Counts a wrong attempt of `client`. */
  readonly wrong: (client: string, now: number) => void
}

export function attemptLimit({
  max,
  windowMs,
  waitMs,
}: {
  max: number
  windowMs: number
  waitMs: number
}): AttemptLimit {
  const misses = new Map<string, number[]>()
  /** The client's wrong attempts still counting; forgets the stale ones. */
  const recent = (client: string, now: number) => {
    const kept = (misses.get(client) ?? []).filter(
      (at) => now - at < windowMs + waitMs,
    )
    if (kept.length === 0) misses.delete(client)
    else misses.set(client, kept)
    return kept
  }
  return {
    waiting: (client, now) => {
      const kept = recent(client, now)
      const last = kept.at(-1)
      // `max` wrong ones within a window that ends at the last, and the
      // wait since it has not run out.
      return (
        last !== undefined &&
        now - last < waitMs &&
        kept.filter((at) => last - at < windowMs).length >= max
      )
    },
    wrong: (client, now) => {
      misses.set(client, [...recent(client, now), now])
    },
  }
}
