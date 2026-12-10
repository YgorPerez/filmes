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
