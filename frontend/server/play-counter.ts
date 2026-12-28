// What a play did, over all its requests: a player asks again after each file
// that fails. Nothing here leaves the process.

const MOST_PLAYS = 500

/** What is kept of each play, from what `begin` makes. `play` is what the client
 * names the play by; nothing is kept of one that names none. */
export function playMemory<A>(begin: () => A) {
  /** The last play to be asked for at the end. */
  const plays = new Map<string, A>()
  return {
    of(play: string | undefined) {
      if (play === undefined) return undefined
      const kept = plays.get(play) ?? begin()
      plays.delete(play)
      plays.set(play, kept)
      const oldest = plays.keys().next().value
      if (plays.size > MOST_PLAYS && oldest !== undefined) plays.delete(oldest)
      return kept
    },
    /** Forgets every play: for tests. */
    clear: () => plays.clear(),
  }
}

/** How many times a play did something. */
export function playCounter() {
  const plays = playMemory(() => ({ count: 0 }))
  return {
    of: (play: string | undefined) => plays.of(play)?.count ?? 0,
    add(play: string | undefined) {
      const kept = plays.of(play)
      if (kept) kept.count++
    },
    clear: plays.clear,
  }
}
