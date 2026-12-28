// The time that a play nobody pressed has for the whole list of an account, before it
// adds a file (#4669). Decision of the Owner, 2026-12-28: "Após 7,5 segundos, pular o
// arquivo só nessa reprodução e tentar outros no idioma preferido antes de outro
// idioma permitido. Em contas grandes e lentas, isso pode impedir a adição automática."

/** For every page and every reading of it, and for all the files of one request. */
const LIST_MS = 7500

/** How long an account that said nothing in all that time is not waited for again by
 * the same play: a search in steps takes one request for each file or height. */
const SILENT_MS = 60_000

/** What is left of it for each account, by what one request read so far. `silent`: the
 * accounts that said nothing to the requests of the play before it, and until when. */
export function listTime(silent = new Map<string, number>()) {
  const left = new Map<string, number>()
  const ends = new Map<string, Set<() => void>>()
  return {
    /** What `work` reads, or undefined once the time is over. Its signal is aborted
     * then, and what it answers later is not heard. */
    async read<A>(
      account: string,
      signal: AbortSignal,
      work: (until: AbortSignal) => Promise<A>,
    ) {
      const ms = left.get(account) ?? LIST_MS
      if (ms <= 0 || (silent.get(account) ?? 0) > Date.now()) return undefined
      const stop = new AbortController()
      const over = Promise.withResolvers<undefined>()
      const end = () => {
        left.set(account, 0)
        silent.set(account, Date.now() + SILENT_MS)
        stop.abort()
        over.resolve(undefined)
      }
      const reading = ends.get(account) ?? new Set()
      ends.set(account, reading.add(end))
      const began = Date.now()
      const timer = setTimeout(end, ms)
      try {
        return await Promise.race([
          work(AbortSignal.any([signal, stop.signal])),
          over.promise,
        ])
      } finally {
        clearTimeout(timer)
        reading.delete(end)
        const rest = ms - (Date.now() - began)
        left.set(account, Math.min(left.get(account) ?? LIST_MS, rest))
      }
    },
    /** Ends the reading under way, whose file took its time. Whether there was one. */
    cut(account: string) {
      const reading = [...(ends.get(account) ?? [])]
      for (const end of reading) end()
      return reading.length > 0
    },
  }
}
export type ListTime = ReturnType<typeof listTime>

const MOST_PLAYS = 500
/** What each play knows of that, by the name its player gave it; the last one to ask at
 * the end. A player from before this may not say which files were passed over. */
const plays = new Map<string, Passed>()
type Passed = { files: Set<string>; silent: Map<string, number> }

function passedBy(play: string) {
  const known = plays.get(play) ?? { files: new Set(), silent: new Map() }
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
  const { files, silent } = passedBy(play)
  return {
    lists: listTime(silent),
    passesOver: (file: string) => void files.add(file),
  }
}
