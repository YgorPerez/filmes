import { createContext, useCallback, useRef, useSyncExternalStore } from 'react'
import type { OpenPanel } from './player-loading'
import { shownOpener } from './player-frame'

// The shape a panel takes on the device (#3647, spec #3644): under a mouse a window over the button that opened it; at
// the side of the picture on a phone held sideways, the film smaller beside it; a sheet under the picture on an upright
// phone. The CSS of each is under its `data-shape` (finder-player.css); what depends on where things are is set here,
// on the dialog itself, before the focus goes in: a list is scrolled to its choice at its real height.

/** `foot`: upright over the whole screen, where the sheet would be under the
 * player, the panel takes the player's own foot. */
type PanelShape = 'window' | 'side' | 'sheet' | 'foot'

/** A phone held upright (the app's phone width, under 900px). */
const PORTRAIT = '(orientation: portrait) and (max-width: 899px)'
/** Upright and so narrow that a 16:9 picture leaves half of it free. */
const NARROW = '(orientation: portrait) and (max-width: 32rem)'
const MOUSE = '(pointer: fine)'

export const wholeNow = () =>
  Boolean(document.fullscreenElement) ||
  // Where the browser has no full screen for it (an iPhone).
  document.querySelector('[data-expanded]') !== null

/** The player of an upright phone, in its place in the page. */
export const inPage = () => !wholeNow() && matchMedia(PORTRAIT).matches

function shapeNow(): PanelShape {
  const whole = wholeNow()
  if (inPage()) return 'sheet'
  if (whole && matchMedia(NARROW).matches) return 'foot'
  return matchMedia(MOUSE).matches ? 'window' : 'side'
}

export function watchShape(change: () => void) {
  const queries = [PORTRAIT, NARROW, MOUSE].map((query) => matchMedia(query))
  for (const query of queries) query.addEventListener('change', change)
  document.addEventListener('fullscreenchange', change)
  const expanded = new MutationObserver(change)
  expanded.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-expanded'],
  })
  return () => {
    for (const query of queries) query.removeEventListener('change', change)
    document.removeEventListener('fullscreenchange', change)
    expanded.disconnect()
  }
}

/** The way back from a whole panel, to the small player's sheet it was opened
 * from (#3654). */
export const PanelBack = createContext<(() => void) | undefined>(undefined)

/** Where a sheet is drawn, over the page; the other shapes, and the server,
 * draw the panel in the player. */
const pageUnder = (shape: PanelShape) =>
  shape === 'sheet'
    ? // A title's sheet is a modal: what is out of it is under it, and inert.
      (document.querySelector('[data-player]')?.closest('dialog') ??
      document.body)
    : undefined

const GAP = 8
const WINDOW_WIDTH = 320
const WINDOW_TALLEST = 544
/** With less than this over its button, the window covers the button. */
const WINDOW_ROOM = 240

/** The window over its button, or under one at the picture's top, inside the
 * frame. Held by the frame's edges, which the buttons keep to as well. */
function placeWindow(
  { style }: HTMLElement,
  frame: HTMLElement,
  opener?: HTMLElement,
) {
  const at = frame.getBoundingClientRect()
  const button = opener?.getBoundingClientRect()
  const width = Math.min(WINDOW_WIDTH, at.width - 2 * GAP)
  const middle = button ? (button.left + button.right) / 2 : at.right
  const right = Math.max(
    GAP,
    Math.min(at.right - middle - width / 2, at.width - width - GAP),
  )
  const under = button !== undefined && button.top - at.top < at.height / 2
  const taken = !button
    ? 0
    : under
      ? button.bottom - at.top
      : at.bottom - button.top
  const edge = at.height - taken - 2 * GAP < WINDOW_ROOM ? 0 : taken
  style.width = `${width}px`
  style.left = 'auto'
  style.right = `${right}px`
  style.top = under ? `${edge + GAP}px` : 'auto'
  style.bottom = under ? 'auto' : `${edge + GAP}px`
  style.maxHeight = `${Math.min(WINDOW_TALLEST, at.height - edge - 2 * GAP)}px`
}

function holdWindow(
  dialog: HTMLElement,
  frame: HTMLElement,
  opener?: HTMLElement,
) {
  const place = () => placeWindow(dialog, frame, opener)
  place()
  const resized = new ResizeObserver(place)
  resized.observe(frame)
  return () => resized.disconnect()
}

/** Brings the picture to the top of what scrolls around it, which gets the room
 * for it at its foot: the last one of a page is clear of the sheet too (#3941).
 * Gives what puts her back, unless she scrolled since. */
function raise(frame: HTMLElement) {
  const sheet = frame.closest<HTMLElement>('[data-sheet-body]')
  const scroller = sheet ?? document.documentElement
  const { style } = sheet ?? document.body
  const before = scroller.scrollTop
  style.paddingBottom = '100vh'
  frame.scrollIntoView({ block: 'start', behavior: 'instant' })
  const raised = scroller.scrollTop
  return () => {
    const stayed = scroller.scrollTop === raised
    style.paddingBottom = ''
    if (stayed) scroller.scrollTo({ top: before, behavior: 'instant' })
  }
}

/** The sheet's top: the picture's foot, brought into the upper half of the
 * screen as the sheet opens, and followed as the page scrolls; never lower
 * than 65% of the screen, which leaves the sheet room. */
function holdSheet(dialog: HTMLElement, frame: HTMLElement) {
  const { style } = dialog
  // A title's sheet holds it, not the screen.
  const around = dialog.parentElement?.closest('dialog')
  const { top, bottom } = frame.getBoundingClientRect()
  const lower = top < 0 || bottom > innerHeight / 2 ? raise(frame) : undefined
  const place = () => {
    const foot = Math.max(frame.getBoundingClientRect().bottom, 0)
    const from = around?.getBoundingClientRect().top ?? 0
    style.top = `${Math.min(foot, innerHeight * 0.65) - from}px`
  }
  place()
  // Of the page, or of the sheet the title is in.
  const scrolls = { passive: true, capture: true }
  addEventListener('scroll', place, scrolls)
  addEventListener('resize', place)
  return () => {
    removeEventListener('scroll', place, scrolls)
    removeEventListener('resize', place)
    lower?.()
  }
}

const useShape = () =>
  useSyncExternalStore(watchShape, shapeNow, (): PanelShape => 'side')

/** Whether the player is the small one of an upright phone (#3654): few
 * controls, one button for the choices, and no game. */
export const useSmallPlayer = () => useShape() === 'sheet'

/** Whether the player is over the whole screen, by the browser's full screen
 * or by filling the page. */
export const useWholePlayer = () =>
  useSyncExternalStore(watchShape, wholeNow, () => false)

/** The shape now, and the refs that put the panel in its place: `anchor` where
 * a sheet would be, were it in the player, and `hold` on the dialog. */
export function usePanelShape(
  kind?: OpenPanel['kind'],
  frame?: (dialog: HTMLDialogElement | null) => void,
) {
  const shape = useShape()
  const anchor = useRef<HTMLSpanElement>(null)
  const own = useRef<HTMLDialogElement>(null)
  // A sheet is another dialog: the caller hears of each.
  const hold = useCallback(
    (dialog: HTMLDialogElement) => {
      own.current = dialog
      const picture = (anchor.current ?? dialog).parentElement
      let letGo: (() => void) | undefined
      if (picture && shape === 'window')
        letGo = holdWindow(dialog, picture, kind && shownOpener(kind))
      if (picture && shape === 'sheet') letGo = holdSheet(dialog, picture)
      frame?.(dialog)
      return () => {
        letGo?.()
        dialog.removeAttribute('style')
        own.current = null
        frame?.(null)
      }
    },
    [shape, kind, frame],
  )
  return { shape, page: pageUnder(shape), anchor, own, hold }
}

/** The focus goes to `target`, in the middle of the panel, clear of its sticky
 * head: the browser would scroll it to the top edge, under the head, and
 * scroll the page too. */
export function focusInPanel(dialog: HTMLDialogElement, target: HTMLElement) {
  target.focus({ preventScroll: true })
  const offset =
    target.getBoundingClientRect().top - dialog.getBoundingClientRect().top
  dialog.scrollTop += offset - dialog.clientHeight / 2
}
