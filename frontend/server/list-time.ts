import { DebridFailure } from './debrid-client'

// The time that a play nobody pressed has for the whole list of an account, before it
// adds a file (#4669). Decision of the Owner, 2026-12-28: "Após 7,5 segundos, pular o
// arquivo só nessa reprodução e tentar outros no idioma preferido antes de outro
// idioma permitido. Em contas grandes e lentas, isso pode impedir a adição automática."

/** For every page and every reading of it, and for all the files of one request. */
const LIST_MS = 7500

/** What is left of it for each account, by what one request read so far. */
export function listTime() {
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
      if (ms <= 0) return undefined
      const stop = new AbortController()
      const over = Promise.withResolvers<undefined>()
      const end = () => {
        left.set(account, 0)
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

const UNLISTED = 'torrents/not whole'
/** The file was not added for want of the list: nothing refused it, and it has no
 * other turn in this play. */
export const unlisted = () =>
  new DebridFailure('file_stalled', { diagnostic: UNLISTED })
export const isUnlisted = (error: unknown) =>
  error instanceof DebridFailure && error.diagnostic === UNLISTED

const MOST_PLAYS = 500
/** The files that each play passed over that way, by the name its player gave it; the
 * last play to do so at the end. A player from before this one may not say which they
 * were. */
const passed = new Map<string, Set<string>>()

export const passedOver = (play: string) => [...(passed.get(play) ?? [])]
export function passOverFor(play: string, file: string) {
  const files = passed.get(play) ?? new Set()
  passed.delete(play)
  passed.set(play, files.add(file))
  const oldest = passed.keys().next().value
  if (passed.size > MOST_PLAYS && oldest !== undefined) passed.delete(oldest)
}
/** She pressed Play again: each has a turn. */
export const forgetPassed = (play: string) => passed.delete(play)
