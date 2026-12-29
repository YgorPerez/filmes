import { deadline, PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import { reportFailure } from '@filmes/finder/failure-report'
import type { AnyRouter, ParsedLocation } from '@tanstack/react-router'
import { useSyncExternalStore } from 'react'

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

/** What a page with a form does before it reads: waits for its own saves, so
 * it does not come with what was there before them. No other page waits. */
export async function savesAnswered({
  route,
  context,
  deps,
  location,
}: {
  route: { id: string }
  context: { owner: { person: string } }
  deps: { pessoa?: string | undefined }
  location: ParsedLocation
}) {
  const key = keyOf(route.id, context.owner.person, deps.pessoa)
  const saves = unanswered.get(key)
  // The read after a save (`readAgain`) is of a page still on screen.
  if (!saves || location.state.readAgain) return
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

/** The last save of each form, and how many times it was drawn anew. */
const last = new Map<string, symbol>()
const drawn = new Map<string, number>()
const listeners = new Set<() => void>()

/** `save` is on its way; it never rejects. Gives what to call once the page
 * shows what it saved, if `form` is no longer the one that sent it: the form
 * there starts anew, unless it has sent a save of its own. */
export function saveStarted(
  page: SavedPage | undefined,
  form: string,
  save: Promise<void>,
) {
  const mine = Symbol('save')
  last.set(form, mine)
  if (page) {
    const saves = unanswered.get(page.key) ?? new Set()
    unanswered.set(page.key, saves.add(save))
    void save.then(() => {
      saves.delete(save)
      if (!saves.size && unanswered.get(page.key) === saves)
        unanswered.delete(page.key)
    })
  }
  return () => {
    if (last.get(form) !== mine) return
    drawn.set(form, (drawn.get(form) ?? 0) + 1)
    for (const changed of listeners) changed()
  }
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
