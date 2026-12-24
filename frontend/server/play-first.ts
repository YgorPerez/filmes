// A Casa's Real-Debrid account answers only so many requests a minute, to the
// plays and to the Conferência do arquivo alike. While one of its plays waits
// for Real-Debrid, a check of the account starts nothing new (#3318).

/** The plays waiting for Real-Debrid now, by the account's key. */
const waiting = new Map<string, Set<Promise<unknown>>>()

/** Runs what a play waits for. */
export async function asPlay<A>(key: string, work: () => Promise<A>) {
  const plays = waiting.get(key) ?? new Set()
  waiting.set(key, plays)
  const play = Promise.withResolvers<void>()
  plays.add(play.promise)
  try {
    return await work()
  } finally {
    plays.delete(play.promise)
    if (!plays.size) waiting.delete(key)
    play.resolve()
  }
}

/** Resolves once no play of the account waits, or with `signal`. */
export async function afterPlays(key: string, signal: AbortSignal) {
  while (waiting.has(key) && !signal.aborted) {
    const { promise, resolve } = Promise.withResolvers<void>()
    const stop = () => resolve()
    signal.addEventListener('abort', stop, { once: true })
    await Promise.race([promise, ...waiting.get(key)!])
    signal.removeEventListener('abort', stop)
  }
}
