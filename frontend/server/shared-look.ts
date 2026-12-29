// Looks at one file of an account's torrent that meet (#4669): a search beside a play
// and the one that comes in its place, the look of a title's page and the play that a
// tap begins, or the link of a failure report. The torrent is added once for them. Who
// comes next goes on with the entry of the one before, and the last to need it
// removes it. Another file of the torrent has an entry of its own: a service lets the
// file of one be chosen once.
import type { Entry } from './check-entries'

type Meeting = {
  /** The looks that use the file now, or wait for their turn. */
  looks: number
  /** What was added for them. */
  entry?: Entry
}
/** By the account and the file: two accounts share nothing. */
const meetings = new Map<string, Meeting>()

const MOST_ENTRIES = 4096
/** The entry that was last added for each file, by the same. */
const added = new Map<string, string>()

/** Whether a look uses the entry of the account: the last of those removes it. */
export const inLook = (account: string, { kind, id }: Entry) =>
  kind === 'torrents' &&
  [...meetings].some(
    ([file, { entry }]) => entry?.id === id && file.startsWith(account + ':'),
  )

/** The entry that was added for the file; whether it is still there is for the
 * account's list to say. */
export const addedFor = (account: string, file: string) =>
  added.get(`${account}:${file}`)

/** Whether the entry was added for some file, this one or another. */
export const isAdded = (id: string) => [...added.values()].includes(id)

/** The entry was added for the file now, and the account's whole list did not have
 * it: whoever used one by that name uses it no more. */
export function addsFor(account: string, file: string, { id }: Entry) {
  for (const [name, meeting] of meetings)
    if (name.startsWith(account + ':') && meeting.entry?.id === id)
      meeting.entry = undefined
  added.delete(`${account}:${file}`)
  added.set(`${account}:${file}`, id)
  const oldest = added.keys().next().value
  if (added.size > MOST_ENTRIES && oldest !== undefined) added.delete(oldest)
}

/** A look at the file begins. */
export function joinLook(account: string, file: string) {
  const name = `${account}:${file}`
  const meeting = meetings.get(name) ?? { looks: 0 }
  meetings.set(name, meeting)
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
      if (meetings.get(name) === meeting) meetings.delete(name)
      return meeting.entry
    },
  }
}

/** Another process begins: for tests, with `closeCheckEntries`. */
export function forgetSharedLooks() {
  meetings.clear()
  added.clear()
}
