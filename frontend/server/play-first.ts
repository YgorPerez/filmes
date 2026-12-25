// A Casa's debrid account answers only so many requests a minute, to the
// plays and to the Conferência do arquivo alike. While one of its plays waits
// for the debrid, a check of the account starts nothing new (#3318).

/** The plays waiting for the debrid now, by the client's `account`. */
const waiting = new Map<string, Set<Promise<unknown>>>()

/** Aborted while any play waits, and another one after the last ends. */
let quiet = new AbortController()

/** Marks the play as waiting for the account, until `end`. */
function begin(account: string) {
  quiet.abort()
  const plays = waiting.get(account) ?? new Set()
  waiting.set(account, plays)
  const play = Promise.withResolvers<void>()
  plays.add(play.promise)
  return function end() {
    plays.delete(play.promise)
    if (!plays.size) waiting.delete(account)
    if (!waiting.size && quiet.signal.aborted) quiet = new AbortController()
    play.resolve()
  }
}

/** Runs what a play waits for, through one account. */
export async function asPlay<A>(account: string, work: () => Promise<A>) {
  const end = begin(account)
  try {
    return await work()
  } finally {
    end()
  }
}

/** Runs a search of the addons, which every play begins with, whether its
 * Casa has a debrid or not (#3605). */
export const asSearch = <A>(work: () => Promise<A>) => asPlay('addons', work)

/** Aborts as soon as any play waits, of whatever account (#3605). */
export const untilPlay = () => quiet.signal

/** Resolves once no play of any account waits. */
export async function afterEveryPlay() {
  while (waiting.size)
    await Promise.all([...waiting.values()].flatMap((plays) => [...plays]))
}

/** A play of a Casa with several keys: it waits for the accounts it uses at
 * the moment, and the checks of the others go on (#3456). */
export function playTurn() {
  let using: (() => void)[] = []
  let over = false
  /** Never leaves a moment between one account and the next: a check of the
   * same one would slip in. */
  const hold = (accounts: readonly string[]) => {
    const before = using
    using = accounts.map(begin)
    for (const end of before) end()
  }
  return {
    hold,
    /** Runs `work` through one account, which stays in use after it until the
     * play goes on to another. Files opened side by side each have theirs. */
    async through<A>(account: string, work: () => Promise<A>) {
      const end = begin(account)
      hold([])
      try {
        return await work()
      } finally {
        if (over) end()
        else using.push(end)
      }
    },
    end() {
      over = true
      hold([])
    },
  }
}
export type PlayTurn = ReturnType<typeof playTurn>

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
