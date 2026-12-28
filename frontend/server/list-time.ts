// The time that a play nobody pressed has for the whole list of an account, before it
// adds a file (#4669). Decision of the Owner, 2026-12-28: "Após 7,5 segundos, pular o
// arquivo só nessa reprodução e tentar outros no idioma preferido antes de outro
// idioma permitido. Em contas grandes e lentas, isso pode impedir a adição automática."

/** For every page and every reading of it, for all the files and in every request of the
 * play. After it that account is asked for no list again in that play. */
const LIST_MS = 7500

/** `left`: what is left of it for each account, by what was read so far. */
function spending(left: Map<string, number>) {
  const reading = new Map<string, number>()
  return {
    /** What `work` reads, or undefined once the time is over. Its signal is aborted
     * then, and what it answers later is not heard. */
    async read<A>(
      account: string,
      signal: AbortSignal,
      work: (until: AbortSignal) => Promise<A>,
    ) {
      const ms = left.get(account) ?? LIST_MS
      if (ms <= 0) return undefined
      const stop = new AbortController()
      const over = Promise.withResolvers<undefined>()
      const end = () => {
        left.set(account, 0)
        stop.abort()
        over.resolve(undefined)
      }
      const count = (more: number) =>
        reading.set(account, (reading.get(account) ?? 0) + more)
      count(1)
      const began = Date.now()
      const timer = setTimeout(end, ms)
      try {
        return await Promise.race([
          work(AbortSignal.any([signal, stop.signal])),
          over.promise,
        ])
      } finally {
        clearTimeout(timer)
        count(-1)
        // Other requests of the play may read it at the same time.
        const rest = (left.get(account) ?? LIST_MS) - (Date.now() - began)
        left.set(account, Math.max(0, rest))
      }
    },
    /** Whether the list of the account is being read: it has its own time. */
    reading: (account: string) => (reading.get(account) ?? 0) > 0,
  }
}

/** The time of a play, by what is `left` of it, and as much again for the search
 * beside it (#5012), by what is left `beside`: once for each account in the whole
 * play too, and neither spends the other's. But what the play waits for is its own
 * time, whoever reads: the two never add up for one file. */
export const listTime = (
  left = new Map<string, number>(),
  beside = new Map<string, number>(),
) => ({
  ...spending(left),
  beside: () => spending(beside),
  /** Runs what the play waits for of the search beside it. */
  async waits(work: Promise<void>) {
    const before = new Map(beside)
    const began = Date.now()
    try {
      await work
    } finally {
      const waited = Date.now() - began
      for (const [account, rest] of beside) {
        const read = Math.min((before.get(account) ?? LIST_MS) - rest, waited)
        left.set(account, Math.max(0, (left.get(account) ?? LIST_MS) - read))
      }
    }
  },
})
export type ListTime = ReturnType<typeof listTime>

const MOST_PLAYS = 500
/** What each play knows of that, by the name its player gave it; the last one to ask at
 * the end. A player from before this may not say which files were passed over. */
const plays = new Map<string, Passed>()
type Passed = {
  files: Set<string>
  left: Map<string, number>
  beside: Map<string, number>
}

function passedBy(play: string) {
  const known = plays.get(play) ?? {
    files: new Set(),
    left: new Map(),
    beside: new Map(),
  }
  plays.delete(play)
  plays.set(play, known)
  const oldest = plays.keys().next().value
  if (plays.size > MOST_PLAYS && oldest !== undefined) plays.delete(oldest)
  return known
}
export const passedOver = (play: string) => [...(plays.get(play)?.files ?? [])]

/** What one request of `play`, when its client names it, has for the lists. A file
 * that she picks by hand is passed over for no other request, and one that she presses
 * Play for gives each file its turn again. */
export function listsOf(
  play: string | undefined,
  { manual, pressed }: { manual?: unknown; pressed?: unknown },
) {
  if (play === undefined || manual === true) return { lists: listTime() }
  if (pressed === true) plays.delete(play)
  const { files, left, beside } = passedBy(play)
  return {
    lists: listTime(left, beside),
    passesOver: (file: string) => void files.add(file),
  }
}
