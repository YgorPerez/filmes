import { deadline, PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import { reportFailure } from '@filmes/finder/failure-report'
import type { AnyRouter, ParsedLocation } from '@tanstack/react-router'
import { useSyncExternalStore } from 'react'
import { readAudioProfile } from '#/content/people'

// The preference saves on their way, for when she leaves the page and comes back before the answer (#4814). A save has
// no deadline (#3166, D18), so the page only waits a while for it, and one answered later corrects the form.

/** The page a save was made on, as it was before the save went. */
export type SavedPage = {
  /** Its match in the router. */
  match: string
  /** Who was logged in. */
  person: string | undefined
  /** The page and whose it is, which is what a read of it knows. */
  key: string
}

const keyOf = (routeId: string, person?: string, whose?: string) =>
  JSON.stringify([routeId, person, whose ?? person])

export function pageOnScreen(router: AnyRouter): SavedPage | undefined {
  const match = router.state.matches.at(-1)
  if (!match) return undefined
  const person: string | undefined = match.context.owner?.person
  const { pessoa } = (match.loaderDeps ?? {}) as { pessoa?: string }
  return {
    match: match.id,
    person,
    key: keyOf(match.routeId, person, pessoa),
  }
}

/** The saves without an answer, by page. */
const unanswered = new Map<string, Set<Promise<void>>>()

/** Half of a page's time: the other is for its read. */
export const SAVE_WAIT_MS = PAGE_LIMIT_MS / 2

/** What a page with a form has from the router as it reads. */
type PageRead = {
  route: { id: string }
  context: { owner: { person: string } }
  deps: { pessoa?: string | undefined }
  location: ParsedLocation
}

/** Waits for the page's own saves, so it does not come with what was there
 * before them. No other page waits. */
async function savesAnswered({ route, context, deps }: PageRead) {
  const key = keyOf(route.id, context.owner.person, deps.pessoa)
  const saves = unanswered.get(key)
  if (!saves) return
  try {
    await deadline(Promise.all(saves), SAVE_WAIT_MS)
  } catch {
    // Only the deadline ends here: a save never rejects. Whoever comes next
    // does not wait for it again.
    if (unanswered.get(key) !== saves) return
    unanswered.delete(key)
    reportFailure({ operation: 'action', code: 'network_timeout' })
  }
}

/** The preferences a page with a form opens with; null when the engine did not
 * give them, which the page says. Read again after a save (`readAgain`), the
 * page is on screen and null is a failure, so it keeps its form. */
export async function readPreferences(page: PageRead) {
  const again = page.location.state.readAgain
  if (!again) await savesAnswered(page)
  const profile = await readAudioProfile({ data: page.deps.pessoa })
  if (!profile && again) throw new Error('Preferences not read')
  return profile
}

/** The saves of each form, whichever time it was open: one on its way at a
 * time, and of those behind it only the last, so that none reaches the server
 * after a newer one. */
const queues = new Map<string, { last: symbol; done: Promise<void> }>()

export type Save = {
  /** She has made no other choice in the form since. */
  isLatest: () => boolean
  /** Its page, if it is opening, still waits for the answer. */
  isAwaited: () => boolean
}

/** Sends a save of `form`, made on `page`, in its turn. `send` never
 * rejects, and is not called once there is a newer one. */
export function queueSave(
  page: SavedPage | undefined,
  form: string,
  send: (save: Save) => Promise<void>,
) {
  const last = Symbol('save')
  const isLatest = () => queues.get(form)?.last === last
  const isAwaited = () => !!page && !!unanswered.get(page.key)?.has(done)
  const done: Promise<void> = (
    queues.get(form)?.done ?? Promise.resolve()
  ).then(() => (isLatest() ? send({ isLatest, isAwaited }) : undefined))
  queues.set(form, { last, done })
  if (!page) return
  const saves = unanswered.get(page.key) ?? new Set()
  unanswered.set(page.key, saves.add(done))
  void done.then(() => {
    saves.delete(done)
    if (!saves.size && unanswered.get(page.key) === saves)
      unanswered.delete(page.key)
  })
}

/** How many times each form started anew. */
const drawn = new Map<string, number>()
const listeners = new Set<() => void>()

/** The form on screen starts anew, from what its page has now. */
export function startAnew(form: string) {
  drawn.set(form, (drawn.get(form) ?? 0) + 1)
  for (const changed of listeners) changed()
}

/** The `key` of a form, which changes when it has to start anew. */
export const useFormDrawn = (form: string) =>
  useSyncExternalStore(
    (changed) => {
      listeners.add(changed)
      return () => listeners.delete(changed)
    },
    () => drawn.get(form) ?? 0,
    () => 0,
  )
