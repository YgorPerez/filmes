import { useSyncExternalStore } from 'react'

// Recomendar opens the same-phone swipe over the new Cartaz (#1482). The
// address stays the Cartaz's (`?feito=aberta`): Nova Sessão leaves the new
// Session's id in this tab's storage as its post lands, and the Cartaz
// takes it once, on its first render. A reload, another tab or the page
// before the JavaScript open the Cartaz alone. Client only.

const KEY = 'filmes-escolher'

/** Where a Nova Sessão post went: a Session it opened asks for the swipe. */
export function askPhoneSwipe(to: string) {
  const url = new URL(to, window.location.origin)
  const opened = /^\/sessoes\/([^/]+)$/u.exec(url.pathname)?.[1]
  if (
    !opened ||
    opened === 'nova' ||
    url.searchParams.get('feito') !== 'aberta'
  )
    return
  try {
    sessionStorage.setItem(KEY, decodeURIComponent(opened))
  } catch {
    // Storage off: the Cartaz opens alone.
  }
}

/** Whether Nova Sessão just opened `session` and asked for the swipe. */
export function phoneAsked(session: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    return sessionStorage.getItem(KEY) === session
  } catch {
    return false
  }
}

/** The ask is taken: a reload opens the Cartaz alone. */
export function forgetPhoneAsk() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing kept, nothing to forget.
  }
}

// "Voltar à votação" (#1530): the same-phone turns stay in this browser
// while the flow is closed, until the match, and the Session's Votar
// reopens them on the turn and card where they stopped. Votar asks the
// route's swipe to open by an event: the head and the swipe are apart.

const VOTING = 'filmes-votacao:'
const OPEN_EVENT = 'filmes-votar'
const SAVED_EVENT = 'filmes-votacao'

/** Asks the Session page's swipe to open. */
export function openVoting(session: string) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: session }))
}

/** Calls `open` whenever Votar asks for the swipe of `session`; gives
 * what stops listening. */
export function onOpenVoting(session: string, open: () => void) {
  const listen = (event: Event) => {
    if ((event as CustomEvent<unknown>).detail === session) open()
  }
  window.addEventListener(OPEN_EVENT, listen)
  return () => window.removeEventListener(OPEN_EVENT, listen)
}

const local = () => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** The turns of `session` this browser keeps, as they were saved; null
 * with none or with storage off. */
export function savedVoting(session: string): unknown {
  try {
    const raw = local()?.getItem(VOTING + session)
    return raw ? (JSON.parse(raw) as unknown) : null
  } catch {
    return null
  }
}

const changed = (session: string) =>
  window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: session }))

/** Keeps the turns of `session`, or forgets them (`null`). */
export function saveVoting(session: string, saved: unknown) {
  try {
    const storage = local()
    if (!storage) return
    const key = VOTING + session
    const before = storage.getItem(key)
    if (saved === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(saved))
    if ((before === null) !== (saved === null)) changed(session)
  } catch {
    // Full or off: the flow starts again next time.
  }
}

/** Calls `change` whenever the turns of `session` start or stop being
 * kept; gives what stops listening. */
export function onSavedVoting(session: string, change: () => void) {
  const listen = (event: Event) => {
    if ((event as CustomEvent<unknown>).detail === session) change()
  }
  window.addEventListener(SAVED_EVENT, listen)
  return () => window.removeEventListener(SAVED_EVENT, listen)
}

/** Whether this browser keeps unfinished turns of `session`: Votar says
 * "Voltar à votação". False on the server and before the JavaScript. */
export function useVotingKept(session: string): boolean {
  return useSyncExternalStore(
    (change) => onSavedVoting(session, change),
    () => savedVoting(session) !== null,
    () => false,
  )
}
