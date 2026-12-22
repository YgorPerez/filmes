import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react'

// How every popover of the web closes (#2712, spec #2709): a menu, a "?" key or a combobox's list closes on a second
// tap of what opened it (the `<details>`' summary does that by itself; a combobox's field toggles), on a press outside
// it (`pointerdown`, so a tap on an empty area of iOS counts, where no click comes), on Esc, which gives the focus
// back to what opened it, and on Back, which closes it before it leaves the page.
//
// Back is a history entry of the popovers' own: one, pushed while any is open, on the address the page already has.
// It goes in past the router's patched `pushState` (the router's `popstate` would load the same page again), and the
// `popstate` that leaves it is taken before the router's listener hears it. A popover closed any other way takes its
// entry out again, unless it is loading another document. A link chosen in a popover waits for that: the click is held,
// the entry goes, and the same link is clicked again, so one Back from the new page returns to this one.

/** The mark of the popovers' history entry. */
const MARK = 'filmesPopover'

type Open = { close: () => void }

/** The popovers open now, the last opened last. */
const opened: Open[] = []
/** The popovers' entry is in the history. */
let pushed = false
/** `popstate`s of our own `history.back()` still to come. */
let ours = 0
/** What waits for the last of them: the link a choice held. */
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
  const navigation = (
    window as {
      navigation?: EventTarget
    }
  ).navigation
  navigation?.addEventListener('navigate', (event) => {
    const destination = (
      event as Event & {
        destination?: { sameDocument?: boolean }
      }
    ).destination
    if (destination?.sameDocument === false) leaving = true
  })
  listening = true
}

const onPop = (event: PopStateEvent) => {
  if (!pushed && ours === 0) return
  event.stopImmediatePropagation()
  if (ours > 0) {
    ours--
    const next = ours === 0 ? afterOurs : undefined
    afterOurs = undefined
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

/** After the last popover closed: its entry goes, if it is still the
 * current one. In the next task, so a choice's navigation lands first. */
function settle() {
  if (opened.length > 0 || !pushed) return
  if (leaving || !onOurEntry()) {
    pushed = false
    return
  }
  pushed = false
  ours++
  window.history.back()
}

/** The popovers' entry is the current one. */
const onOurEntry = () => {
  const state: unknown = window.history.state
  return pushed && state !== null && typeof state === 'object' && MARK in state
}

/** A click with the main button and no key held: one that stays in the
 * tab. */
const plainClick = (event: MouseEvent) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)

/** A link that opens in this tab. */
const sameTab = (link: HTMLAnchorElement) =>
  (!link.target || link.target === '_self') && !link.hasAttribute('download')

/** The link in `root` a click follows in this tab, if any. */
function followed(root: HTMLElement, event: MouseEvent) {
  const link =
    event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!(link instanceof HTMLAnchorElement) || !root.contains(link)) return null
  return plainClick(event) && sameTab(link) ? link : null
}

/** A click on a link in `root` that would navigate in this tab: held until
 * the popovers' entry is gone, then clicked again. */
function holdChoice(root: HTMLElement) {
  return (event: MouseEvent) => {
    const link = followed(root, event)
    if (link === null || !onOurEntry()) return
    event.preventDefault()
    event.stopImmediatePropagation()
    pushed = false
    ours++
    afterOurs = () => link.click()
    window.history.back()
  }
}

/** While a popover is open, from now until the returned release: a press
 * outside `root`, Esc or Back calls `close`; `focus` says to give the focus
 * back to what opened it (Esc with the focus inside). */
function dismissWhileOpen(
  root: HTMLElement,
  close: (focus: boolean) => void,
): () => void {
  const doc = root.ownerDocument
  const self: Open = { close: () => close(false) }
  const down = (event: PointerEvent) => {
    if (!root.contains(event.target as Node)) close(false)
  }
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || opened.at(-1) !== self) return
    // Esc is the popover's, not a sheet's around it.
    event.preventDefault()
    close(root.contains(doc.activeElement))
  }
  // In the capture, before the link's own handlers and the router's.
  const choice = holdChoice(root)
  doc.addEventListener('pointerdown', down)
  doc.addEventListener('keydown', key)
  root.addEventListener('click', choice, { capture: true })
  opened.push(self)
  push()
  return () => {
    doc.removeEventListener('pointerdown', down)
    doc.removeEventListener('keydown', key)
    root.removeEventListener('click', choice, { capture: true })
    const at = opened.indexOf(self)
    if (at >= 0) opened.splice(at, 1)
    setTimeout(settle, 0)
  }
}

/** `dismissWhileOpen` for a popover React holds: `root` holds what opens
 * it and what it shows; `open` says it shows now. */
export function useDismiss(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  close: (focus: boolean) => void,
) {
  const latest = useRef(close)
  useLayoutEffect(() => {
    latest.current = close
  })
  // In the commit, so the history entry is there before the next event.
  useLayoutEffect(() => {
    const node = root.current
    if (!open || node === null) return
    return dismissWhileOpen(node, (focus) => latest.current(focus))
  }, [root, open])
}

/** A field that opens a list: its press toggles the list, so a second tap
 * closes what the first (or the focus) opened. Spread on the field. */
export function useToggleField(
  open: boolean,
  show: () => void,
  hide: () => void,
) {
  const wasOpen = useRef(false)
  return {
    onPointerDown: () => {
      wasOpen.current = open
    },
    onClick: () => {
      if (wasOpen.current) hide()
      else show()
      wasOpen.current = false
    },
  }
}

// A `<details>` that opens over the page (a chip's menu, the ⋯ of a poster or a row, the Cartaz's "?") closes like
// any popover, and on a choice that is a link. Opening one closes the others of its `name`, the HTML exclusive accordion. A ref callback: React calls
// the cleanup it returns; give it a stable one (the function itself, or one from `useCallback`), or every render
// takes its popover's history entry out and in again.

/** The `name` the Cartaz head's popovers share, so one opens at a time. */
export const HEAD_POPOVERS = 'cartaz-head'

export const closeOnOutside = (details: HTMLDetailsElement | null) => {
  if (!details) return
  const doc = details.ownerDocument
  let release: (() => void) | undefined
  const sync = () => {
    if (details.open && !release)
      release = dismissWhileOpen(details, (focus) => {
        details.open = false
        if (focus) details.querySelector('summary')?.focus()
      })
    else if (!details.open && release) {
      release()
      release = undefined
    }
    // The browser closes the others by their `name`; this does it where
    // the exclusive accordion is missing (Firefox before 130).
    if (!details.open || details.name === '') return
    for (const other of doc.querySelectorAll<HTMLDetailsElement>(
      `details[name="${details.name}"]`,
    ))
      if (other !== details) other.open = false
  }
  // A choice that is a link closes the menu too: one that stays in the app
  // leaves the page open under it.
  const chosen = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('a'))
      details.open = false
  }
  details.addEventListener('click', chosen)
  sync()
  // Not the `toggle` event, which comes a task later: a Back pressed at
  // once would leave the page before the history entry is there.
  const watch = new MutationObserver(sync)
  watch.observe(details, { attributeFilter: ['open'] })
  return () => {
    details.removeEventListener('click', chosen)
    watch.disconnect()
    release?.()
  }
}

/** A `<details>` menu that closes itself after a choice: `ref` goes on
 * it, and `close` closes it. */
export function useDetailsMenu() {
  const details = useRef<HTMLDetailsElement | null>(null)
  const ref = useCallback((element: HTMLDetailsElement | null) => {
    details.current = element
    const release = closeOnOutside(element)
    return () => {
      release?.()
      details.current = null
    }
  }, [])
  const close = useCallback(() => {
    if (details.current) details.current.open = false
  }, [])
  return { ref, close }
}
