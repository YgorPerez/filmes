import { openStorage } from '#/ui/open-storage'
import type { QueryClient } from '@tanstack/react-query'
import { ownerQuery } from './owner'
import { editQueue, type Edit, type Answer } from '@filmes/finder/edits'
import {
  errorCode,
  isCancelled,
  reportFailure,
} from '@filmes/finder/failure-report'
import { openEdits } from './edits-database'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
const post = createServerFn({ method: 'POST' })
  .validator((edit: Edit) => edit)
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { editCaller } = await import('#/platform/lists')
    const caller = await editCaller(getRequest())
    if (!caller) return { locked: true }
    const { applyEdit } = await import('#/platform/personal-edits')
    return applyEdit(data, caller)
  })
const key = 'finder.edits.v1'
const lockedKey = 'finder.edits.locked'
const slot = (id: string) => key + '.' + id

// The edits wait in IndexedDB (`edits-database.ts`). The old place, localStorage, still counts: a browser of before
// #3491 has edits there, a tab still on that version puts more, and it is where they go when IndexedDB is refused.

/** The edits in the old place, by id. */
function olderEdits() {
  const store = openStorage()
  const rows = new Map<string, Edit>()
  if (!store) return rows
  // The first version kept them all in one key.
  const legacy = JSON.parse(store.getItem(key) ?? '[]') as Edit[]
  for (const row of legacy) store.setItem(slot(row.id), JSON.stringify(row))
  if (legacy.length) store.removeItem(key)
  for (const name of Object.keys(store)) {
    const text = name.startsWith(key + '.') && store.getItem(name)
    if (text) rows.set(name.slice(key.length + 1), JSON.parse(text) as Edit)
  }
  return rows
}
const olderLocked = () => openStorage()?.getItem(lockedKey) ?? undefined
function forgetOlder(ids: Iterable<string>) {
  const store = openStorage()
  for (const id of ids) store?.removeItem(slot(id))
}
function storage() {
  const store = openStorage()
  if (!store) throw Error('Storage unavailable')
  return store
}

const told = new Set<string>()
/** Says why IndexedDB did not take or give the edits, once a page: only the kind of
 * the error, and nothing of the title she is on. */
function refused(error: unknown) {
  const code = `edits_${errorCode((error as Error | null)?.name)}` as const
  if (told.has(code)) return
  told.add(code)
  reportFailure({ operation: 'page', code, film: undefined })
}

/** Runs `run` once more when the browser aborts it, as it does to what is under
 * way when it closes the database under the page. Nothing of an aborted
 * transaction was written, so the second run is the only one that counts; one
 * aborted too is thrown, as any other refusal. */
const againIfAborted = <T>(run: () => Promise<T>, renew?: () => void) =>
  run().catch((error: unknown) => {
    if (!isCancelled(error)) throw error
    renew?.()
    return run()
  })

/** A browser may leave the opening with no answer; she does not wait. */
const OPEN_MS = 5000
async function openInTime() {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new DOMException('', 'TimeoutError')),
      OPEN_MS,
    )
  })
  try {
    const open = () => openEdits(() => (opening = undefined))
    return await Promise.race([againIfAborted(open), late])
  } catch (error) {
    refused(error)
  } finally {
    clearTimeout(timer)
  }
}
type Database = Awaited<ReturnType<typeof openEdits>>
/** Undefined where it is refused, for as long as the page is open. */
let opening: Promise<Database | undefined> | undefined

/** What `use` makes of the database, in one transaction; undefined where it is
 * refused. Aborted, it runs again on another connection: the one it had may be
 * closed before the browser says so. */
function inDatabase<T>(use: (db: Database) => Promise<T>) {
  let used: typeof opening
  return againIfAborted(
    async () => {
      used = opening ??= openInTime()
      const db = await used
      return db && { value: await use(db) }
    },
    () => {
      // Another call may have opened the new one already.
      if (opening === used) opening = undefined
    },
  )
}

/** Every edit that waits, in either place. The old one is read first: an edit
 * on its way is then in one of them or in both, never in none. `unread`: the
 * new one did not open, and may have more. */
async function held() {
  const older = olderEdits()
  const locked = olderLocked()
  const read = await inDatabase((db) => db.read())
  if (!read) {
    // With neither place, what waits is not known.
    storage()
    return { rows: [...older.values()], locked, unread: true }
  }
  const kept = read.value
  for (const id of kept.moved) older.delete(id)
  for (const row of kept.rows) older.set(row.id, row)
  return {
    rows: [...older.values()],
    locked: locked ?? kept.locked,
    unread: false,
  }
}
/** Undefined when it cannot tell, once it said why. */
const heldOrTold = () =>
  held().catch((error: unknown) => {
    refused(error)
    return undefined
  })

/** Moves what is in the old place. It leaves there only once the new one has
 * it, and the new one takes each edit a single time. */
async function adopt() {
  const older = olderEdits()
  const locked = olderLocked()
  if (!older.size && !locked) return
  if (!(await inDatabase((db) => db.adopt(older, locked)))) return
  forgetOlder(older.keys())
  if (locked) openStorage()?.removeItem(lockedKey)
}

/** One tab at a time, one on the version before included. */
const alone = <T>(run: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request(key, run) : run()

async function write(rows: Edit[], previous: Edit[]) {
  const saved = new Set(previous)
  const put = rows.filter((row) => !saved.has(row))
  const left = new Set(rows.map((row) => row.id))
  const drop = previous.map((row) => row.id).filter((id) => !left.has(id))
  const older = olderEdits()
  const moved = [...drop, ...put.map((row) => row.id)].filter((id) =>
    older.has(id),
  )
  try {
    if (await inDatabase((db) => db.change(put, drop, moved))) {
      forgetOlder(moved)
      return
    }
  } catch (error) {
    refused(error)
    // One that stays there would be sent after she discarded it.
    if (drop.some((id) => !older.has(id))) throw error
  }
  const store = storage()
  for (const row of put) store.setItem(slot(row.id), JSON.stringify(row))
  forgetOlder(drop)
}
const queue = editQueue(async () => (await held()).rows, write)

/** Whose edits wait for her to sign in again; undefined to let them go. */
async function lockEdits(person?: string) {
  const done = await inDatabase((db) => db.lock(person))
  if (!done && person) storage().setItem(lockedKey, person)
  if (done || !person) openStorage()?.removeItem(lockedKey)
}

const waits = (rows: Edit[] | undefined, person?: string) =>
  !rows || rows.some((row) => !person || row.person === person)

/** Whether an edit waits, read now; true when it cannot tell. */
export const editsWait = async (person?: string) =>
  waits((await heldOrTold())?.rows, person)

/** What Sair would leave here: whether an edit of hers waits, and whether one
 * may wait where it was not read. */
export async function editsLeft(person: string) {
  const now = await heldOrTold()
  return {
    waits: now !== undefined && waits(now.rows, person),
    unread: now?.unread ?? true,
  }
}

// The page also asks where it cannot wait for an answer, so what waits is kept here too, read again at each change.
let seen: Edit[] | undefined
let looks = 0
const listeners = new Set<() => void>()
async function look() {
  const turn = ++looks
  // Not knowing holds what an edit would hold.
  const rows = (await heldOrTold())?.rows
  if (turn !== looks) return
  seen = rows
  for (const refresh of listeners) refresh()
}
/** As `editsWait`, by the last reading; `subscribeEdits` keeps it up. */
export const hasPendingEdits = (person?: string) => waits(seen, person)

let others: BroadcastChannel | undefined
/** The other tabs, which hear of each change here. */
function otherTabs() {
  if (!others && 'BroadcastChannel' in window) {
    others = new BroadcastChannel('finder-edits')
    others.onmessage = () => void look()
  }
  return others
}
async function notify() {
  await look()
  otherTabs()?.postMessage(null)
}

export function subscribeEdits(refresh: () => void) {
  listeners.add(refresh)
  otherTabs()
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(key)) void look()
  }
  window.addEventListener('storage', changed)
  void look()
  // Not moved now, they still count, and the next change moves them.
  void alone(adopt).catch(() => {})
  return () => {
    listeners.delete(refresh)
    window.removeEventListener('storage', changed)
  }
}
async function authorized(person: string) {
  return (
    navigator.onLine &&
    (await ownerQuery.queryFn())?.person === person &&
    navigator.onLine
  )
}
export async function pendingEdits(person: string) {
  if (!(await editsWait(person))) return []
  if (!navigator.onLine) {
    // Only the server can confirm who may see or resolve a conflict.
    const rows = (await localEdits(person))?.filter((row) => !row.conflict)
    return rows?.length ? rows : null
  }
  if (!(await authorized(person))) return null
  // A confirmed author can discard a locked queue at logout without reading it.
  return (await localEdits(person)) ?? undefined
}
async function localEdits(person: string) {
  const { rows, locked } = await held()
  return locked === person ? null : rows.filter((row) => row.person === person)
}
const send = async (edit: Edit): Promise<Answer> => {
  if (!navigator.onLine) return { pending: true }
  const result = await post({ data: edit, signal: AbortSignal.timeout(10000) })
  if (result.locked) await lockEdits(edit.person)
  return result
}
let syncing = 0
export const syncingEdits = () => syncing > 0
async function changeEdits<T>(run: () => Promise<T>) {
  try {
    syncing++
    return await alone(async () => {
      await adopt().catch(refused)
      return run()
    })
  } finally {
    syncing--
    await notify()
  }
}
// The live session decides the sender independently of the page being shown.
// A different account never gets this author's payload or delivery result.
export async function syncEdits(displayed: string, client: QueryClient) {
  if (!navigator.onLine || !(await editsWait())) return
  // The connection can still be coming up when the browser fires online.
  // Retry the live identity check without consulting a cached page owner.
  const person = (
    await client.fetchQuery({
      queryKey: ['edit-author'],
      queryFn: ownerQuery.queryFn,
      staleTime: 0,
      gcTime: 0,
      retry: 2,
    })
  )?.person
  if (person !== displayed && (await editsWait(displayed))) {
    await lockEdits(displayed)
    await notify()
  }
  if (!person) return
  const sent = await changeEdits(async () => {
    if ((await held()).locked === person) await lockEdits()
    return queue.sync(person, send)
  })
  if (sent) return person
}
export const retryEdit = (edit: Edit) =>
  changeEdits<Answer>(async () => {
    if (!navigator.onLine && !edit.conflict) return { pending: true }
    if (!(await authorized(edit.person))) throw Error('Author required')
    return queue.retry(edit, send)
  })
/** The server says who may discard. Without its answer, offline or while the
 * connection is still coming up, she may drop the edits the page shows her
 * then: all but a conflict. Refused, the edit would be sent after she had
 * discarded it (#3129). */
async function authorizeDiscard(person: string, id?: string) {
  const owner = navigator.onLine
    ? await ownerQuery.queryFn().catch(() => undefined)
    : undefined
  if (owner?.person === person) return
  const rows = owner === undefined ? await localEdits(person) : null
  if (!rows || rows.some((row) => (!id || row.id === id) && row.conflict))
    throw Error('Author required')
}

export const discardEdit = (person: string, id?: string, conflict?: string) =>
  changeEdits(async () => {
    await authorizeDiscard(person, id)
    const mine = await queue.pending(person)
    if (id && mine.find((row) => row.id === id)?.conflict !== conflict) return
    await queue.discard(person, id)
    const { rows, locked } = await held()
    if (locked === person && !waits(rows, person)) await lockEdits()
  })
export const saveEdit = (edit: Edit) =>
  changeEdits<Answer>(async () => {
    if (!(await localEdits(edit.person))) return { locked: true }
    return queue.submit(edit, send)
  })
