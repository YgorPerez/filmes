import {
  useEffect,
  useRef,
  type PointerEvent,
  type SyntheticEvent,
} from 'react'

// A finger held on a card (#2968). The browser's own answer to it, the menu
// of the link or its picture, and the tap the release would make are both
// taken away. The mouse keeps the browser's menu: there the ⋯ is in reach.

/** As long as the phone's own long press. */
const HOLD_MS = 500
/** A finger that moves this far is scrolling. */
const SLOP = 10

/** The handlers of what is held; put `HOLDABLE` on it as well. */
export function useLongPress(open: () => void) {
  const press = useRef<{
    x: number
    y: number
    timer?: ReturnType<typeof setTimeout>
    opened: boolean
  } | null>(null)
  const drop = () => {
    clearTimeout(press.current?.timer)
    press.current = null
  }
  const answer = () => {
    const held = press.current
    if (!held || held.opened) return
    clearTimeout(held.timer)
    held.opened = true
    navigator.vibrate?.(10)
    open()
  }
  useEffect(() => () => clearTimeout(press.current?.timer), [])
  const quiet = (event: SyntheticEvent) => {
    if (press.current) event.preventDefault()
  }
  return {
    onPointerDown(event: PointerEvent) {
      drop()
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      press.current = {
        x: event.clientX,
        y: event.clientY,
        timer: setTimeout(answer, HOLD_MS),
        opened: false,
      }
    },
    onPointerMove(event: PointerEvent) {
      const held = press.current
      if (!held || held.opened) return
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLOP)
        drop()
    },
    onPointerCancel: drop,
    // The browser may call it a long press before the timer does.
    onContextMenu(event: SyntheticEvent) {
      quiet(event)
      answer()
    },
    onDragStart: quiet,
    onTouchEnd(event: SyntheticEvent) {
      if (press.current?.opened) event.preventDefault()
      drop()
    },
  }
}

/** No callout of the link nor selected words under the finger. */
export const HOLDABLE = 'select-none [-webkit-touch-callout:none]'
