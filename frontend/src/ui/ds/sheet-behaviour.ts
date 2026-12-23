import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react'

// What the sheet (`sheet.tsx`) does besides drawing itself: open as a modal and give the focus back to what opened
// it, and follow a finger down its handle to close (#1342).

/** Opens the dialog as a modal while `open`, and closes it after. The
 * focus goes into it (to `first` when given) and, once it closes or goes
 * away, back to what had it before, unless the closing put it elsewhere. */
function useModal(
  ref: RefObject<HTMLDialogElement | null>,
  open: boolean,
  first?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const dialog = ref.current
    if (dialog === null || !open) return
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.open = true
    }
    // The sheet takes the focus, not its first button: a ring on Fechar
    // at every opening reads as a selection. The browser leaves it on
    // the opener when nothing inside asks for it (#1060).
    if (first?.current) first.current.focus()
    else if (!dialog.contains(document.activeElement)) dialog.focus()
    return () => {
      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close()
        else dialog.open = false
      }
      // Unless whoever closed it already put the focus somewhere (the
      // swipe's card title).
      const now = document.activeElement
      const lost = now === null || now === document.body || dialog.contains(now)
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [ref, open, first])
}

/** `useModal` for a dialog that comes a render after the piece that draws
 * it (`shadcn/sheet.tsx`): `place` is the dialog's ref. */
export function usePlacedModal(
  open: boolean,
  first?: RefObject<HTMLElement | null>,
) {
  const ref = useRef<HTMLDialogElement>(null)
  const [placed, setPlaced] = useState(false)
  useModal(ref, open && placed, first)
  const place = (dialog: HTMLDialogElement | null) => {
    ref.current = dialog
    setPlaced(dialog !== null)
  }
  return { ref, place }
}

/** How far down, as a share of the sheet's height, a drag closes it; a
 * quick flick closes it from less. */
const CLOSE_SHARE = 0.25
const FLICK_PX_PER_MS = 0.5
const FLICK_MIN_PX = 40

/** Dragging the sheet's top (the handle and the header) down moves it
 * with the finger; let go far enough, or with a flick, and it closes. A
 * press on a button there stays the button's. By touch or pen: a mouse
 * has the X. */
export function useDragClose(
  ref: RefObject<HTMLDialogElement | null>,
  onClose: () => void,
) {
  const start = useRef<{ y: number; at: number } | null>(null)
  const place = (dialog: HTMLDialogElement, dy: number | null) => {
    dialog.style.translate = dy === null ? '' : `0 ${dy}px`
    dialog.style.transition = dy === null ? '' : 'none'
  }
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      const target = event.target as Element
      if (target.closest('button, a, input, select, textarea')) return
      // A mouse has the X; a finger or a pen drags.
      if (event.pointerType === 'mouse') return
      start.current = { y: event.clientY, at: event.timeStamp }
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // A pointer the browser no longer tracks: the drag goes on
        // without the capture.
      }
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const dialog = ref.current
      if (start.current === null || dialog === null) return
      place(dialog, Math.max(0, event.clientY - start.current.y))
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const dialog = ref.current
      const from = start.current
      start.current = null
      if (from === null || dialog === null) return
      const dy = Math.max(0, event.clientY - from.y)
      const speed = dy / Math.max(1, event.timeStamp - from.at)
      place(dialog, null)
      if (
        dy > dialog.offsetHeight * CLOSE_SHARE ||
        (dy > FLICK_MIN_PX && speed > FLICK_PX_PER_MS)
      )
        onClose()
    },
    onPointerCancel: () => {
      start.current = null
      if (ref.current) place(ref.current, null)
    },
  }
}

/** Scrolls the sheet's body, and only it, to `target`'s top (#1590): the
 * header with the X stays where it is. Outside a sheet, nothing moves. */
export function scrollSheetTo(target: HTMLElement | null) {
  const body = target?.closest<HTMLElement>('[data-sheet-body]')
  if (!target || !body) return
  const by =
    target.getBoundingClientRect().top - body.getBoundingClientRect().top
  body.scrollTop += by - (clearOf(target) || SHEET_BODY_GAP)
}

/** The room a section asks over it (`scroll-mt-*`): under the title page's
 * tabs, which stay at the body's top. */
const clearOf = (target: HTMLElement) =>
  Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0

/** The body's own top padding (`py-4`), kept above a section scrolled to. */
const SHEET_BODY_GAP = 16

// A chart wider than its card scrolls inside it (#611), and opens with its latest period in view (#1361): the right
// edge of the scroller sits on the end of the `latest` share of its width, so a phone shows December, not January,
// and the page never looks like the year stops early.

/** The ref of the scroller; `latest` is the share of the drawing, from 0
 * to 1, whose end should be in view. */
export function useScrollToLatest<T extends HTMLElement>(latest: number) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const scroller = ref.current
    if (scroller === null || scroller.scrollWidth <= scroller.clientWidth)
      return
    scroller.scrollLeft = Math.max(
      0,
      latest * scroller.scrollWidth - scroller.clientWidth,
    )
  }, [latest])
  return ref
}

/** The share of `values` up to the last one above zero; all of it when
 * none is. */
export const latestShare = (values: readonly number[]) => {
  const last = values.findLastIndex((value) => value > 0)
  return last < 0 ? 1 : (last + 1) / values.length
}
