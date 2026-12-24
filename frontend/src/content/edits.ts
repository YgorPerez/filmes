import { openStorage } from '#/ui/billboard-marks'
import type { QueryClient } from '@tanstack/react-query'
import { ownerQuery } from './owner'
import { editQueue, type Edit, type Answer } from '@filmes/finder/edits'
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
function storage() {
  const store = openStorage()
  if (!store) throw Error('Storage unavailable')
  return store
}
const key = 'finder.edits.v1'
const locked = 'finder.edits.locked'
// Separate keys keep independent tabs from replacing one another's edits.
const slot = (row: Edit) => key + '.' + row.id
const read = () => {
  const store = storage()
  const legacy = JSON.parse(store.getItem(key) ?? '[]') as Edit[]
  for (const row of legacy) store.setItem(slot(row), JSON.stringify(row))
  if (legacy.length) store.removeItem(key)
  return Object.keys(store)
    .filter((k) => k.startsWith(key + '.'))
    .map((k) => JSON.parse(store.getItem(k)!) as Edit)
}
const queue = editQueue(
  async () => read(),
  async (rows, previous) => {
    const store = storage()
    const saved = new Set(previous)
    for (const row of rows)
      if (!saved.has(row)) store.setItem(slot(row), JSON.stringify(row))
    for (const row of previous)
      if (!rows.some((e) => e.id === row.id)) store.removeItem(slot(row))
  },
)
export function hasPendingEdits(person?: string) {
  try {
    return read().some((row) => !person || row.person === person)
  } catch {
    return true
  }
}
const editEvent = 'finder-edits'
const notify = () => window.dispatchEvent(new Event(editEvent))

export function subscribeEdits(refresh: () => void) {
  window.addEventListener(editEvent, refresh)
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(key + '.')) refresh()
  }
  window.addEventListener('storage', changed)
  return () => {
    window.removeEventListener(editEvent, refresh)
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
  if (!hasPendingEdits(person)) return []
  if (!navigator.onLine) {
    // Only the server can confirm who may see or resolve a conflict.
    const rows = localEdits(person)?.filter((row) => !row.conflict)
    return rows?.length ? rows : null
  }
  if (!(await authorized(person))) return null
  // A confirmed author can discard a locked queue at logout without reading it.
  return localEdits(person) ?? undefined
}
function localEdits(person: string) {
  return storage().getItem(locked) === person
    ? null
    : read().filter((row) => row.person === person)
}
const send = async (edit: Edit): Promise<Answer> => {
  if (!navigator.onLine) return { pending: true }
  const result = await post({ data: edit, signal: AbortSignal.timeout(10000) })
  if (result.locked) storage().setItem(locked, edit.person)
  return result
}
let syncing = 0
export const syncingEdits = () => syncing > 0
async function changeEdits<T>(run: () => Promise<T>) {
  try {
    syncing++
    return await (navigator.locks ? navigator.locks.request(key, run) : run())
  } finally {
    syncing--
    notify()
  }
}
// The live session decides the sender independently of the page being shown.
// A different account never gets this author's payload or delivery result.
export async function syncEdits(displayed: string, client: QueryClient) {
  if (!navigator.onLine || !hasPendingEdits()) return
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
  if (person !== displayed && hasPendingEdits(displayed)) {
    storage().setItem(locked, displayed)
    notify()
  }
  if (!person) return
  const sent = await changeEdits(async () => {
    const store = storage()
    if (store.getItem(locked) === person) store.removeItem(locked)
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
  const rows = owner === undefined ? localEdits(person) : null
  if (!rows || rows.some((row) => (!id || row.id === id) && row.conflict))
    throw Error('Author required')
}

export const discardEdit = (person: string, id?: string, conflict?: string) =>
  changeEdits(async () => {
    await authorizeDiscard(person, id)
    if (
      id &&
      read().find((row) => row.person === person && row.id === id)?.conflict !==
        conflict
    )
      return
    await queue.discard(person, id)
    if (!hasPendingEdits(person) && storage().getItem(locked) === person)
      storage().removeItem(locked)
  })
export const saveEdit = (edit: Edit) =>
  changeEdits<Answer>(async () => {
    if (!localEdits(edit.person)) return { locked: true }
    return queue.submit(edit, send)
  })
