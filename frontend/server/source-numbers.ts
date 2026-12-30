// The numbers a play's files go by, while addons still answer (#3239). A
// client asks for a file by its number, so one already sent keeps it, and
// what a late addon brings is numbered after. Nothing here leaves the process.
import type { Stream } from './addons/stremio'

/** Movies keep the first place supplied for a torrent. Episodes may have
 * several independently selectable files in the same torrent. */
export const listedFile = (s: Stream) =>
  s.episodeCode
    ? (s.uncertainFile ?? JSON.stringify([s.hash, s.index]))
    : s.hash

type Sent = Map<string, { next: number; index?: number }>

const MOST_PLAYS = 500
/** Longer than any film with a pause in it. */
const KEPT_MS = 12 * 60 * 60_000
/** The one that asked last at the end. */
const plays = new Map<string, { files: Sent; asked: number }>()

const numbersOf = (play: string) => {
  const known = plays.get(play)
  return known && Date.now() - known.asked < KEPT_MS ? known.files : undefined
}

function remember(play: string, files: Sent) {
  plays.delete(play)
  plays.set(play, { files, asked: Date.now() })
  for (const [old, { asked }] of plays) {
    if (plays.size <= MOST_PLAYS && Date.now() - asked < KEPT_MS) break
    plays.delete(old)
  }
}

/** Forgets every play: for tests. */
export function forgetNumbers() {
  plays.clear()
}

/** The numbers of `play`, or by rank alone without one. One that `starts`
 * has sent nothing yet. */
export function sourceNumbers(play?: string, starts = false) {
  if (play !== undefined && starts) plays.delete(play)
  // Read each time: requests of the play run side by side.
  const sent = () => (play === undefined ? undefined : numbersOf(play))
  /** `ranked`, best first, each with its number. */
  function number<S extends Stream>(ranked: readonly S[]) {
    const known = sent()
    let last = known?.size ?? 0
    return ranked.map((s) => ({
      ...s,
      next: known?.get(listedFile(s))?.next ?? ++last,
    }))
  }
  return {
    sent: (s: Stream) => sent()?.has(listedFile(s)) === true,
    /** `streams` with the file of each torrent that was sent: another
     * addon may name another, and the file's id would change with it. One sent
     * without a place gets a late one beside its id (#5229). */
    files: (streams: Stream[]) =>
      streams.map((s) => {
        const known = sent()?.get(listedFile(s))
        if (!known) return s
        const { index } = known
        return { ...s, index, place: index ?? s.index }
      }),
    number,
    /** Keeps the numbers of the files about to be sent, once an addon, the
     * count of seeds or a refusal may still change the list (`more`). */
    keep: (files: readonly (Stream & { next: number })[], more: boolean) => {
      const known = sent()
      if (play === undefined || (!known && !more)) return
      const kept = new Map(known)
      for (const file of files) {
        const key = listedFile(file)
        const { next, index } = file
        if (!kept.has(key)) kept.set(key, { next, index })
      }
      remember(play, kept)
    },
  }
}
