// What a Conferência do arquivo (#3316) adds to a debrid account, a Casa's or
// the Finder's, by the id the service gave each entry: letters and digits in
// Real-Debrid, a number in TorBox (after `usenet-` for an NZB, which it numbers
// apart), and never the same in two accounts. Only these are ever deleted. A play
// that comes to use one takes it (`takeEntry`), and it is the Casa's from then
// on. They are kept in a SQLite of their own (`FILMES_CHECK_ENTRIES`, in the
// volume; in memory without it), so what a crash or a deploy leaves behind is
// removed on the account's next check: no key, title, Casa or Person.
import { DatabaseSync } from 'node:sqlite'
import { forgetSharedLooks } from './shared-look'

/** By the name of Real-Debrid's own list: an NZB is among the `torrents`. */
export type Entry = { kind: 'torrents' | 'downloads'; id: string }

const nameOf = ({ kind, id }: Entry) => `${kind}/${id}`

/** Entries of the checks running in this process. */
const live = new Set<string>()
/** Entries that are the Casa's (a play uses them, or they were there), and the
 * ones deleted or being deleted, latest last. */
const taken = new Set<string>()
const deleted = new Map<string, Deletion>()
type Deletion = {
  settled: Promise<void>
  /** The `moment` it was over. */
  over?: number
}
const MAX_REMEMBERED = 5000

function forgetOldest(names: Set<string> | Map<string, unknown>) {
  const oldest = names.keys().next().value
  if (names.size > MAX_REMEMBERED && oldest !== undefined) names.delete(oldest)
}

let moments = 0
/** Now, to compare with the end of a deletion: Real-Debrid may give a new entry
 * the id of a deleted one, and only what it answers to an add or an unrestrict
 * sent after the deletion was over is new. */
export const moment = () => ++moments

/** Whether the entry, in the answer to what was sent at `sent`, is not the one
 * a check deleted. From then on the id is the new one's. */
function isNew(name: string, sent?: number) {
  const over = deleted.get(name)?.over
  if (sent !== undefined && over !== undefined && over < sent)
    deleted.delete(name)
  return !deleted.has(name)
}

let opened: { path: string; db: DatabaseSync } | undefined

function database() {
  const path = process.env.FILMES_CHECK_ENTRIES ?? ':memory:'
  if (opened?.path === path) return opened.db
  // Another path is a restart, for tests; the first one forgets nothing.
  if (opened) closeCheckEntries()
  const db = new DatabaseSync(path, { timeout: 500 })
  try {
    db.exec(`PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS check_entries (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        account TEXT NOT NULL,
        PRIMARY KEY (kind, id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS check_turns (
        name TEXT PRIMARY KEY,
        until INTEGER NOT NULL
      ) STRICT;`)
  } catch (error) {
    db.close()
    throw error
  }
  opened = { path, db }
  return db
}

/** Closes the store and forgets what this process knows, as a restart does:
 * for tests. */
export function closeCheckEntries() {
  opened?.db.close()
  opened = undefined
  forgetSharedLooks()
  live.clear()
  taken.clear()
  deleted.clear()
}

/** A store that fails changes no play, and leaves what memory knows. */
function quietly(run: (db: DatabaseSync) => void) {
  try {
    run(database())
  } catch (error) {
    console.warn('check entries: store failed:', (error as Error).message)
  }
}

const keep = ({ kind, id }: Entry, account: string) =>
  quietly((db) =>
    db
      .prepare('INSERT OR REPLACE INTO check_entries VALUES (?, ?, ?)')
      .run(kind, id, account),
  )

function forget({ kind, id }: Entry) {
  quietly((db) =>
    db
      .prepare('DELETE FROM check_entries WHERE kind = ? AND id = ?')
      .run(kind, id),
  )
}

/** How long a check may have a torrent to itself, from the list of the account
 * to the removal of what it added: longer than all of that takes. A process that
 * stopped in the middle leaves its turn to this. */
const TURN_MS = 2 * 60_000

/** Takes the turn to look at a torrent of an account, for every Casa on that key
 * and also for the other process while a deploy swaps them. What gives it back,
 * or undefined when another check has it, or the store failed: then nothing may
 * be added. */
export function takeTurn(name: string) {
  let took = false
  const now = Date.now()
  const until = now + TURN_MS
  quietly((db) => {
    db.prepare('DELETE FROM check_turns WHERE until <= ?').run(now)
    const { changes } = db
      .prepare('INSERT OR IGNORE INTO check_turns VALUES (?, ?)')
      .run(name, until)
    took = changes === 1
  })
  if (!took) return undefined
  return () =>
    quietly((db) =>
      // Not the turn of who took it once this one was over.
      db
        .prepare('DELETE FROM check_turns WHERE name = ? AND until = ?')
        .run(name, until),
    )
}

/** Takes the entry off the record to delete it: only who does may. A play, also
 * of the other process, takes it off first. */
function claim({ kind, id }: Entry) {
  let account: string | undefined
  quietly((db) => {
    const row = db
      .prepare(
        'DELETE FROM check_entries WHERE kind = ? AND id = ? RETURNING account',
      )
      .get(kind, id) as { account: string } | undefined
    account = row?.account
  })
  return account
}

/** Keeps an entry a check just added to `account`. False when a play already
 * uses it: Real-Debrid may answer an add, `sent` then, with an entry it has. */
export function recordEntry(account: string, entry: Entry, sent: number) {
  const name = nameOf(entry)
  if (taken.has(name) || live.has(name) || !isNew(name, sent)) return false
  live.add(name)
  keep(entry, account)
  return true
}

/** Whether an entry of the account is still on the record as added by this server, and
 * used by no play: it goes on as that, also after a restart. */
export function stillOurs(entry: Entry) {
  const name = nameOf(entry)
  if (taken.has(name) || deleted.has(name)) return false
  let kept = false
  quietly((db) => {
    kept =
      db
        .prepare('SELECT 1 FROM check_entries WHERE kind = ? AND id = ?')
        .get(entry.kind, entry.id) !== undefined
  })
  if (kept) live.add(name)
  return kept
}

/** Whether the entry is still a running check's own. */
export const isCheckEntry = (entry: Entry) => live.has(nameOf(entry))

/** Whether a check deleted the entry, or is deleting it. */
export const isDeleted = (entry: Entry) => deleted.has(nameOf(entry))

/** A play is about to use the entry: no check deletes it any more. False when
 * one already did, and then only once it is gone from the account. An entry
 * from a list of the account has no `sent`: the list may be older than that. */
export async function takeEntry(entry: Entry, sent?: number) {
  const name = nameOf(entry)
  if (!isNew(name, sent)) {
    await deleted.get(name)?.settled
    return false
  }
  leaveEntry(entry)
  return true
}

/** The entry is not a check's, or no longer: it stays in the account. */
export function leaveEntry(entry: Entry) {
  const name = nameOf(entry)
  live.delete(name)
  taken.add(name)
  forgetOldest(taken)
  forget(entry)
}

/** What earlier checks left in `account`: a crash, a deploy or Real-Debrid out
 * of reach. Undefined when the store fails: nothing may be added then. */
export function leftEntries(account: string) {
  let left: Entry[] | undefined
  quietly((db) => {
    const rows = db
      .prepare('SELECT kind, id FROM check_entries WHERE account = ?')
      .all(account) as Entry[]
    left = rows.filter(
      (row) => !live.has(nameOf(row)) && !taken.has(nameOf(row)),
    )
  })
  return left
}

/** Whether a check, or the report of a failure, added the entry and no play took it
 * since. So too when the store failed, and nobody knows. */
export const ofCheck = (account: string, entry: Entry) =>
  isCheckEntry(entry) ||
  (leftEntries(account)?.some((one) => nameOf(one) === nameOf(entry)) ?? true)

/** Deletes the entry with `work`, unless it is the Casa's, and says whether it did.
 * One that `work` could not delete stays in the store, for the next check, and a play
 * may use it. */
export async function deleteEntry(entry: Entry, work: () => Promise<void>) {
  const name = nameOf(entry)
  if (taken.has(name)) return false
  const account = claim(entry)
  if (account === undefined) return false
  // Before anything is asked: a play may look at any moment.
  const deletion = work()
  const mine: Deletion = { settled: deletion.catch(() => {}) }
  deleted.set(name, mine)
  forgetOldest(deleted)
  try {
    await deletion
    mine.over = moment()
    return true
  } catch (error) {
    deleted.delete(name)
    // For the account's next check, unless a play came to use it meanwhile.
    if (!taken.has(name)) keep(entry, account)
    throw error
  } finally {
    live.delete(name)
  }
}
