import { useBlocker } from '@tanstack/react-router'
import { useEffect, useRef, type RefObject } from 'react'

// Leaving an editor with changes not saved (#968, map #919): the browser
// asks before the page goes away (a reload, a closed tab, a plain link), and
// the route asks before one of the app's links takes the reader elsewhere.
// The piece holds what is unsaved and says it with `useBeforeUnload`; the
// route, which has the router, asks with `useLeaveQuestion`. Once the
// piece's own form is on its way (`sent`), nothing asks.

/** The browser asks before the page goes away while `unsaved`, but not
 * for the page's own POST (`sent`, set as it leaves). */
export function useBeforeUnload(
  unsaved: boolean,
  sent: RefObject<boolean | null>,
) {
  useEffect(() => {
    if (!unsaved) return
    const ask = (event: BeforeUnloadEvent) => {
      if (!sent.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved, sent])
}

/** The route's side: `onUnsaved` goes to the piece, which says whether it
 * holds changes not saved; an app link to another page then asks
 * `question` first. A link to the same page (a filter, a search) stays and
 * keeps the changes. */
export function useLeaveQuestion(question: string) {
  const unsaved = useRef(false)
  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      unsaved.current &&
      next.pathname !== current.pathname &&
      !window.confirm(question),
    enableBeforeUnload: false,
  })
  return (value: boolean) => {
    unsaved.current = value
  }
}

// Leaving the page for another address, the whole page loading, as a
// link does: a film picker whose pick is an address (#924). Apart, so a
// test hears where the page would go.

/** Loads `href`. */
export const leave = (href: string) => window.location.assign(href)
