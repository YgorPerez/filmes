import { openStorage } from '#/ui/billboard-marks'
import { ownerQuery } from './owner'
import { createServerFn } from '@tanstack/react-start'
import { editQueue, type Edit, type Answer } from '@filmes/finder/edits'
import { requestContext } from '#/platform/form-post'

const post = createServerFn({ method: 'POST' })
  .validator((edit: Edit) => edit)
  .handler(async ({ data }) => {
    const { webEdit } = await import('#/platform/personal-edits')
    return webEdit(requestContext().http, data)
  })
function storage() {
  const store = openStorage()
  if (!store) throw Error('Storage unavailable')
  return store
}
const key = 'finder.edits.v1'
const locked = 'finder.edits.locked'
const read = () => JSON.parse(storage().getItem(key) ?? '[]') as Edit[]
const queue = editQueue(
  async () => read(),
  async (rows) => {
    if (rows.length) storage().setItem(key, JSON.stringify(rows))
    else storage().removeItem(key)
  },
)
export function hasPendingEdits() {
  try {
    return !!storage().getItem(key)
  } catch {
    return true
  }
}
export const editEvent = 'finder-edits'
export function pendingEdits(person: string) {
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
async function changeEdits(person: string, run: () => Promise<Answer | void>) {
  try {
    const work = () => run()
    return (
      (await (navigator.locks
        ? navigator.locks.request(key, work)
        : work())) ?? { pending: true }
    )
  } finally {
    window.dispatchEvent(new CustomEvent(editEvent, { detail: person }))
  }
}
export const retryEdit = (edit: Edit) =>
  changeEdits(edit.person, () => queue.retry(edit, send))
export const discardEdit = (person: string, id?: string) =>
  changeEdits(person, () => queue.discard(person, id))
export const saveEdit = (edit: Edit) =>
  changeEdits(edit.person, async () => {
    if (!pendingEdits(edit.person)) return { locked: true }
    return queue.submit(edit, send)
  })
export async function unlockEdits(person: string) {
  if (storage().getItem(locked) !== person) return
  if ((await ownerQuery.queryFn())?.person !== person) return
  if (storage().getItem(locked) === person) storage().removeItem(locked)
}
