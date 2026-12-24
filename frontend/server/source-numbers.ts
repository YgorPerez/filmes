// The numbers a play's files go by, while addons still answer (#3239). A
// client asks for a file by its number, so one already sent keeps it, and
// what a late addon brings is numbered after. Nothing here leaves the process.
import type { Stream } from './addons/stremio'

type Sent = { next: number; index?: number }

const MOST_PLAYS = 500
const plays = new Map<string, Map<string, Sent>>()

/** Forgets every play: for tests. */
export function forgetNumbers() {
  plays.clear()
}

/** The numbers of `play`, or by rank alone without one. One that `starts`
 * has sent nothing yet. */
export function sourceNumbers(play?: string, starts = false) {
  if (play !== undefined && starts) plays.delete(play)
  // Read each time: requests of the play run side by side.
  const sent = () => (play === undefined ? undefined : plays.get(play))
  /** `ranked`, best first, each with its number. */
  function number<S extends Stream>(ranked: readonly S[]) {
    const known = sent()
    let last = known?.size ?? 0
    return ranked.map((s) => ({
      ...s,
      next: known?.get(s.hash)?.next ?? ++last,
    }))
  }
  return {
    sent: (hash: string) => sent()?.has(hash) === true,
    /** `streams` with the file of each torrent that was sent: another
     * addon may name another, and the file's id would change with it. */
    files: (streams: Stream[]) =>
      streams.map((s) => {
        const known = sent()?.get(s.hash)
        return known ? { ...s, index: known.index } : s
      }),
    number,
    /** Keeps the numbers of the files about to be sent, once an addon or the
     * count of seeds may still change the list (`more`). */
    keep: (files: readonly (Stream & { next: number })[], more: boolean) => {
      const known = sent()
      if (play === undefined || (!known && !more)) return
      const kept = new Map(known)
      for (const { hash, next, index } of files)
        if (!kept.has(hash)) kept.set(hash, { next, index })
      plays.delete(play)
      plays.set(play, kept)
      if (plays.size > MOST_PLAYS) plays.delete(plays.keys().next().value!)
    },
  }
}
