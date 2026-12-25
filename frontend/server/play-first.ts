// A Casa's debrid account answers only so many requests a minute, to the
// plays and to the Conferência do arquivo alike. While one of its plays waits
// for the debrid, a check of the account starts nothing new (#3318).

/** The plays waiting for the debrid now, by the client's `account`. */
const waiting = new Map<string, Set<Promise<unknown>>>()

/** Runs what a play waits for. */
export async function asPlay<A>(account: string, work: () => Promise<A>) {
  const plays = waiting.get(account) ?? new Set()
  waiting.set(account, plays)
  const play = Promise.withResolvers<void>()
  plays.add(play.promise)
  try {
    return await work()
  } finally {
    plays.delete(play.promise)
    if (!plays.size) waiting.delete(account)
    play.resolve()
  }
}

/** Resolves once no play of the account waits, or with `signal`. */
export async function afterPlays(account: string, signal: AbortSignal) {
  while (waiting.has(account) && !signal.aborted) {
    const { promise, resolve } = Promise.withResolvers<void>()
    const stop = () => resolve()
    signal.addEventListener('abort', stop, { once: true })
    await Promise.race([promise, ...waiting.get(account)!])
    signal.removeEventListener('abort', stop)
  }
}
