// What a Conferência do arquivo (#3316) adds to a Casa's Real-Debrid account,
// by the id Real-Debrid gave each entry. Only these are ever deleted. A play
// that comes to use one takes it (`takeEntry`), and it is the Casa's from then
// on. They are kept in a SQLite of their own (`FILMES_CHECK_ENTRIES`, in the
// volume; in memory without it), so what a crash or a deploy leaves behind is
// removed on the account's next check: no key, title, Casa or Person.
import { DatabaseSync } from 'node:sqlite'

/** By the name of Real-Debrid's own list. */
export type Entry = { kind: 'torrents' | 'downloads'; id: string }

const nameOf = ({ kind, id }: Entry) => `${kind}/${id}`

/** Entries of the checks running in this process. */
const live = new Set<string>()
/** Entries that are the Casa's (a play uses them, or they were there), and the
 * ones deleted or being deleted, latest last. */
const taken = new Set<string>()
const deleted = new Map<string, Promise<void>>()
const MAX_REMEMBERED = 5000

function forgetOldest(names: Set<string> | Map<string, unknown>) {
  const oldest = names.keys().next().value
  if (names.size > MAX_REMEMBERED && oldest !== undefined) names.delete(oldest)
}

let opened: { path: string; db: DatabaseSync } | undefined

function database() {
  const path = process.env.FILMES_CHECK_ENTRIES ?? ':memory:'
  if (opened?.path === path) return opened.db
  closeCheckEntries()
  const db = new DatabaseSync(path, { timeout: 500 })
  try {
    db.exec(`PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS check_entries (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        account TEXT NOT NULL,
        PRIMARY KEY (kind, id)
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

function forget({ kind, id }: Entry) {
  quietly((db) =>
    db
      .prepare('DELETE FROM check_entries WHERE kind = ? AND id = ?')
      .run(kind, id),
  )
}

/** Keeps an entry a check just added to `account`. False when a play already
 * uses it: Real-Debrid may answer an add with an entry it has. */
export function recordEntry(account: string, entry: Entry) {
  const name = nameOf(entry)
  if (taken.has(name) || live.has(name) || deleted.has(name)) return false
  live.add(name)
  quietly((db) =>
    db
      .prepare('INSERT OR REPLACE INTO check_entries VALUES (?, ?, ?)')
      .run(entry.kind, entry.id, account),
  )
  return true
}

/** Whether the entry is still a running check's own. */
export const isCheckEntry = (entry: Entry) => live.has(nameOf(entry))

/** Whether a check deleted the entry, or is deleting it. */
export const isDeleted = (entry: Entry) => deleted.has(nameOf(entry))

/** A play is about to use the entry: no check deletes it any more. False when
 * one already did, and then only once it is gone from the account. */
export async function takeEntry(entry: Entry) {
  const name = nameOf(entry)
  const deletion = deleted.get(name)
  if (deletion) {
    await deletion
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

/** Deletes the entry with `work`, unless it is the Casa's. One that `work` could
 * not delete stays in the store, for the next check, and a play may use it. */
export async function deleteEntry(entry: Entry, work: () => Promise<void>) {
  const name = nameOf(entry)
  if (taken.has(name)) return
  // Before anything is asked: a play may look at any moment.
  const deletion = work()
  const settled = deletion.catch(() => {})
  deleted.set(name, settled)
  forgetOldest(deleted)
  try {
    await deletion
    forget(entry)
  } catch (error) {
    deleted.delete(name)
    throw error
  } finally {
    live.delete(name)
  }
}
