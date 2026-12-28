// What each account has downloaded, kept between the requests of a play and of
// the plays after it (#4616): reading the whole list took over a second of
// each. It is only a hint. A play that meets an entry that is gone adds its
// file again, and one it does not show is added as any other.
type Entries = ReadonlyMap<string, string>
type Kept = { entries: Map<string, string>; read: number }

/** How long a list is good as it is, and how long it still serves while it is
 * read again behind the request. */
const FRESH_MS = 60_000
const KEPT_MS = 30 * 60_000
const MOST_ACCOUNTS = 200
/** The reading behind a request has a time of its own. */
const READING_MS = 15_000

const lists = new Map<string, Kept>()
const reading = new Set<string>()
/** Counts what this server changed in an account: a list asked for before the
 * change may lack it. */
const changes = new Map<string, number>()

/** Forgets every list: for tests. */
export function forgetKeptLists() {
  lists.clear()
  reading.clear()
  changes.clear()
}

async function readList(
  account: string,
  read: () => Promise<Map<string, string> | undefined>,
) {
  const before = changes.get(account)
  const began = Date.now()
  const entries = await read()
  if (entries && changes.get(account) === before) {
    lists.delete(account)
    if (lists.size >= MOST_ACCOUNTS) lists.delete(lists.keys().next().value!)
    lists.set(account, { entries, read: began })
  }
  return entries
}

function readBehind(
  account: string,
  read: (signal: AbortSignal) => Promise<Map<string, string> | undefined>,
) {
  if (reading.has(account)) return
  reading.add(account)
  readList(account, () => read(AbortSignal.timeout(READING_MS)))
    .catch((error: unknown) => {
      // The play has the list it had, and an account that refuses this one
      // refuses to open the file too.
      const why = error instanceof Error ? error.name : 'unknown'
      console.warn('Finder debrid list not read again', why)
    })
    .finally(() => reading.delete(account))
}

/** The entry behind each hash the account has downloaded. `read` gives none
 * when the service did not say, and that is not kept. */
export async function keptList(
  account: string,
  signal: AbortSignal,
  read: (signal: AbortSignal) => Promise<Map<string, string> | undefined>,
): Promise<Entries> {
  const kept = lists.get(account)
  const age = kept ? Date.now() - kept.read : Infinity
  if (kept && age < KEPT_MS) {
    if (age >= FRESH_MS) readBehind(account, read)
    return new Map(kept.entries)
  }
  return (await readList(account, () => read(signal))) ?? new Map()
}

/** A play found the file of `hash` ready in the entry `id`. */
export function entryReady(account: string, hash: string, id: string) {
  const kept = lists.get(account)
  if (kept?.entries.get(hash) === id) return
  changes.set(account, (changes.get(account) ?? 0) + 1)
  kept?.entries.set(hash, id)
}

/** The entry `id` left the account. */
export function entryLeft(account: string, id: string) {
  changes.set(account, (changes.get(account) ?? 0) + 1)
  const entries = lists.get(account)?.entries
  if (!entries) return
  for (const [hash, held] of entries) if (held === id) entries.delete(hash)
}
