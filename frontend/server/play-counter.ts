// How many times a play did something, over all its requests: a player asks
// again after each file that fails. Nothing here leaves the process.

const MOST_PLAYS = 500

/** `play` is what the client names the play by; one that names none is not
 * counted. */
export function playCounter() {
  /** The last play to count at the end. */
  const plays = new Map<string, number>()
  return {
    of: (play: string | undefined) =>
      play === undefined ? 0 : (plays.get(play) ?? 0),
    add(play: string | undefined) {
      if (play === undefined) return
      const count = (plays.get(play) ?? 0) + 1
      plays.delete(play)
      plays.set(play, count)
      const oldest = plays.keys().next().value
      if (plays.size > MOST_PLAYS && oldest !== undefined) plays.delete(oldest)
    },
    /** Forgets every play: for tests. */
    clear: () => plays.clear(),
  }
}
