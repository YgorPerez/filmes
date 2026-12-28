// Looks at one torrent of an account that meet (#4669): a search beside a play and
// the one that comes in its place, or the look of a title's page and the play that
// a tap begins. The torrent is added once. Who comes next goes on with the entry of
// the one before, and the last of them to need it removes it.
import type { Entry } from './check-entries'

type Meeting = {
  /** The looks that use the torrent now, or wait for their turn. */
  looks: number
  /** What was added for them. */
  entry?: Entry
}
/** By the account and the torrent: two accounts share nothing. */
const meetings = new Map<string, Meeting>()

/** Whether a look uses the entry of the account: the last of those removes it. */
export const inLook = (account: string, { kind, id }: Entry) =>
  kind === 'torrents' &&
  [...meetings].some(
    ([torrent, { entry }]) =>
      entry?.id === id && torrent.startsWith(account + ':'),
  )

/** The account's whole list did not have the entry, and it was added now: whoever used
 * one by that name uses it no more. */
export function isAddedAnew(account: string, { id }: Entry) {
  for (const [torrent, meeting] of meetings)
    if (torrent.startsWith(account + ':') && meeting.entry?.id === id)
      meeting.entry = undefined
}

/** A look at `torrent` begins. */
export function joinLook(torrent: string) {
  const meeting = meetings.get(torrent) ?? { looks: 0 }
  meetings.set(torrent, meeting)
  meeting.looks++
  let over = false
  return {
    /** It goes on with `entry`, added for it or by the look before it. */
    uses(entry: Entry) {
      meeting.entry = entry
    },
    /** It is over. Answers what is to be removed, once nobody else needs it. */
    leave() {
      if (over) return undefined
      over = true
      if (--meeting.looks > 0) return undefined
      meetings.delete(torrent)
      return meeting.entry
    },
  }
}
