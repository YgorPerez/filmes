import { type RefObject, useLayoutEffect, useRef } from 'react'

// Back closes an open popover of the web before it leaves the page (#2712, spec #2709). The shadcn pieces over Base UI
// (`popover.tsx`, `menu.tsx`, the comboboxes, #2745) close on a second tap of what opened them, a press outside and
// Esc by themselves; this is what Base UI does not do.
//
// Back is a history entry of the popovers' own: one, pushed while any is open, on the address the page already has.
// It goes in past the router's patched `pushState` (the router's `popstate` would load the same page again), and the
// `popstate` that leaves it is taken before the router's listener hears it. A popover closed any other way takes its
// entry out again, unless it is loading another document. Nothing that moves the page leaves the entry behind, so one
// Back from the new address returns to this one: a link chosen in a popover is held, the entry goes, and the same link
// is clicked again; an address the router pushes by code while the entry is the current one takes its place.

/** The mark of the popovers' history entry. */
const MARK = 'filmesPopover'

type Open = { close: () => void }

/** The popovers open now, the last opened last. */
const opened: Open[] = []
/** The popovers' entry is in the history. */
let pushed = false
/** `popstate`s of our own `history.back()` still to come. */
let ours = 0
/** What waits for the last of them. */
let afterOurs: (() => void) | undefined
/** A choice in a popover is loading another document: a `history.back()`
 * now would cancel it. */
let leaving = false
let listening = false

function listen() {
  // At the window, a capture listener runs before the router's.
  window.addEventListener('popstate', onPop, { capture: true })
  window.addEventListener('beforeunload', () => (leaving = true))
  window.addEventListener('pageshow', () => (leaving = false))
  // Where the Navigation API is, it says so as the link is followed.
  const navigation = (window as { navigation?: EventTarget }).navigation
  navigation?.addEventListener('navigate', (event) => {
    const destination = (
      event as Event & { destination?: { sameDocument?: boolean } }
    ).destination
    if (destination?.sameDocument === false) leaving = true
  })
  // The router's `pushState` (its own patch, read as it flushes): while
  // the entry is the current one, the new address replaces it.
  const routerPush = window.history.pushState.bind(window.history)
  window.history.pushState = (data, unused, url) => {
    if (!onOurEntry()) {
      routerPush(data, unused, url)
      return
    }
    pushed = false
    window.history.replaceState(data, unused, url)
  }
  listening = true
}

const onPop = (event: PopStateEvent) => {
  if (!pushed && ours === 0) return
  event.stopImmediatePropagation()
  if (ours > 0) {
    ours--
    const next = ours === 0 ? afterOurs : undefined
    if (ours === 0) afterOurs = undefined
    next?.()
    return
  }
  pushed = false
  for (const popover of [...opened].reverse()) popover.close()
}

function push() {
  if (!listening) listen()
  if (pushed) return
  const state: unknown = window.history.state
  History.prototype.pushState.call(
    window.history,
    { ...(state && typeof state === 'object' ? state : {}), [MARK]: true },
    '',
    window.location.href,
  )
  pushed = true
}

/** The popovers' entry is the current one. */
const onOurEntry = () => {
  const state: unknown = window.history.state
  return pushed && state !== null && typeof state === 'object' && MARK in state
}

/** Runs `then` once the popovers' entry is out of the history: at once
 * when there is none. */
function afterBack(then: () => void) {
  if (!onOurEntry()) {
    pushed = false
    then()
    return
  }
  pushed = false
  ours++
  const before = afterOurs
  afterOurs = () => {
    before?.()
    then()
  }
  window.history.back()
}

/** After the last popover closed: its entry goes, if it is still the
 * current one. In the next task, so a choice's navigation lands first. */
function settle() {
  if (opened.length > 0 || !pushed) return
  if (leaving || !onOurEntry()) {
    pushed = false
    return
  }
  afterBack(() => {})
}

/** A click with the main button and no key held: one that stays in the
 * tab. */
const plainClick = (event: MouseEvent) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)

/** The link in `root` a click follows in this tab, if any. */
function followed(root: HTMLElement | null, event: MouseEvent) {
  const link =
    event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!(link instanceof HTMLAnchorElement) || !root?.contains(link)) return null
  const sameTab =
    (!link.target || link.target === '_self') && !link.hasAttribute('download')
  return plainClick(event) && sameTab ? link : null
}

/** While `open`, the popovers' entry is in the history and Back calls
 * `close`; a link followed in `root` (the popup) waits for the entry to
 * go, then is clicked again. */
export function useBackClose(
  open: boolean,
  close: () => void,
  root: RefObject<HTMLElement | null>,
) {
  const latest = useRef(close)
  useLayoutEffect(() => {
    latest.current = close
  })
  // In the commit, so the history entry is there before the next event.
  useLayoutEffect(() => {
    if (!open) return
    const self: Open = { close: () => latest.current() }
    // At the document, in the capture: before the link's own handlers,
    // Base UI's and the router's.
    const hold = (event: MouseEvent) => {
      const link = followed(root.current, event)
      if (link === null || !onOurEntry()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      afterBack(() => link.click())
    }
    document.addEventListener('click', hold, { capture: true })
    opened.push(self)
    push()
    return () => {
      document.removeEventListener('click', hold, { capture: true })
      const at = opened.indexOf(self)
      if (at >= 0) opened.splice(at, 1)
      setTimeout(settle, 0)
    }
  }, [open, root])
}
