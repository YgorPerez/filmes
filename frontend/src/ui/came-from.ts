import { useRouter } from '@tanstack/react-router'
import { useEffect, useSyncExternalStore } from 'react'
import type { Tab } from './ds/tab-bar'
import { keptVote } from './film-sheet-back'
import { BACK_TO_EXPLORE } from './tab-landings.copy'

// Where she came from (#1039): the page before this one in the app, by the
// history entry, with its title and the tab the bar marked there. A page
// reached from another tab keeps that tab lit (the Hoje guide's Importar
// stays under Hoje), and a page whose way back depends on the way in (the
// film's page, a name's, Avaliar, Seguindo, Estatísticas) says where she
// was and goes back there, by the browser's history, so the page she left
// comes back as she left it. The entries live in the tab's session, so a
// reload keeps them; the server knows none, and the page it draws has the
// fixed way back until the browser takes over.

export type CameFrom = {
  /** The page she came from. */
  readonly href: string
  /** Its name, the `<title>` without " · filmes"; empty when it had none. */
  readonly title: string
  /** The tab the bar marked there. */
  readonly tab: Tab | null
  /** The history entry right before this one: back goes there. */
  readonly direct: boolean
}

const STORAGE_KEY = 'filmes-came-from'
const SEARCH_KEY = 'filmes-explore-search'
/** The entries a session keeps, the newest. */
const KEEP = 50

const trail = new Map<string, CameFrom>()
let current: CameFrom | null = null
let exploreSearch = ''
const listeners = new Set<() => void>()

const set = (
  next: CameFrom | null,
  location: { pathname: string; searchStr: string },
) => {
  if (location.pathname === BACK_TO_EXPLORE.href) {
    exploreSearch = location.searchStr
    try {
      sessionStorage.setItem(SEARCH_KEY, exploreSearch)
    } catch {
      // Storage blocked: keep the search in memory.
    }
  }
  current = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function restore() {
  try {
    const search = sessionStorage.getItem(SEARCH_KEY)
    exploreSearch = search?.startsWith('?') ? search : ''
    const saved: unknown = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? '[]',
    )
    if (!Array.isArray(saved)) return
    for (const pair of saved as [string, CameFrom][]) trail.set(...pair)
  } catch {
    // No storage (a private window, blocked site data): memory only.
  }
}

function save() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...trail].slice(-KEEP)))
  } catch {
    // As above.
  }
}

const TABS: readonly Tab[] = ['today', 'explore', 'friends', 'you']

/** The tab the bar marks now (`data-tab` on its links). */
function markedTab(): Tab | null {
  const tab = document.querySelector<HTMLElement>(
    '[data-tab][aria-current="page"]',
  )?.dataset.tab
  return TABS.find((t) => t === tab) ?? null
}

/** The page's name from its `<title>` ("Galeria · filmes"). */
const pageName = (title: string) =>
  title === 'filmes' ? '' : title.replace(/ · filmes$/, '')

type Location = {
  readonly href: string
  readonly pathname: string
  readonly state: { readonly __TSR_key?: string; readonly __TSR_index?: number }
}

/** What `to` came from, as she goes from `from` to it; null where it is
 * the first page of the tab or the way in is not known. */
export function entryFor(
  from: Location | undefined,
  to: Location,
  known: ReadonlyMap<string, CameFrom>,
  here: { title: string; tab: Tab | null },
): CameFrom | null {
  const key = to.state.__TSR_key
  if (key !== undefined && known.has(key)) return known.get(key) ?? null
  if (from === undefined) return null
  const [was, is] = [from.state.__TSR_index, to.state.__TSR_index]
  // The same page with another query: it came from where that one did,
  // right before it still when the query replaced the entry.
  if (from.pathname === to.pathname) {
    const before = from.state.__TSR_key
    const entry = before === undefined ? undefined : known.get(before)
    return entry ? { ...entry, direct: entry.direct && is === was } : null
  }
  // Back (or forward) to an entry it never saw: not the way in.
  if (was !== undefined && is !== undefined && is <= was) return null
  return {
    href: from.href,
    title: pageName(here.title),
    tab: here.tab,
    direct: true,
  }
}

/** Follows the router's moves; once, in the root. */
export function useTrackCameFrom() {
  const router = useRouter()
  useEffect(() => {
    restore()
    const location = router.state.location
    const first = location.state.__TSR_key
    set((first !== undefined && trail.get(first)) || null, location)
    return router.subscribe('onBeforeNavigate', (event) => {
      if (!event.hrefChanged) return
      const entry = entryFor(event.fromLocation, event.toLocation, trail, {
        title: document.title,
        tab: markedTab(),
      })
      const key = event.toLocation.state.__TSR_key
      if (key !== undefined && entry !== null && !trail.has(key)) {
        trail.set(key, entry)
        save()
      }
      set(entry, event.toLocation)
    })
  }, [router])
}

/** Where she came from; null on the server and before the browser knows. */
export const useCameFrom = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  )

/** The way back of a page whose way in varies: the page she came from,
 * by its name, else `fallback`. */
export function useBack(fallback: { href: string; label: string }) {
  const came = useCameFrom()
  const search = useSyncExternalStore(
    subscribe,
    () => exploreSearch,
    () => '',
  )
  const samePage = came?.href.split(/[?#]/)[0] === fallback.href
  if (fallback.href === BACK_TO_EXPLORE.href) {
    // Keep the exact entry for history Back (pages and scroll). A fresh
    // page has no entry, only the last search in this tab (#1689).
    if (samePage) return { href: came.href, label: fallback.label }
    if (came === null && search)
      return { href: fallback.href + search, label: fallback.label }
  }
  // Where the page goes back to anyway: its own name for it.
  if (!came?.title || samePage) return fallback
  return { href: came.href, label: came.title }
}

/** Whether a click on a way back (`data-back`) to `href` may go back in
 * the history instead: the page she came from, right before this one. */
export const goesBack = (href: string) =>
  current !== null && current.direct && current.href === href

/** The vote's card she opened this page from (#1585): the address of the
 * vote, which kept the card's sheet as she tapped "Abrir página", when she
 * came here from it (or the way in is not known, a page the server drew);
 * else null. Null on the server: the storage is the tab's. */
export function useVoteBack(): string | null {
  const came = useCameFrom()
  const vote = useSyncExternalStore(subscribe, keptVote, () => null)
  if (vote === null) return null
  // By the path: the router may write the vote's query its own way.
  const path = (href: string) => href.split(/[?#]/)[0]
  return came === null || path(came.href) === path(vote) ? vote : null
}
