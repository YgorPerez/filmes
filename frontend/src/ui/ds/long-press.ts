import {
  useEffect,
  useRef,
  type PointerEvent,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'

// A finger held on a card (#2968). The browser's own answer to it, the menu
// of the link or its picture, and the tap the release would make are both
// taken away. Resume cards also accept a desktop context menu.

/** As long as the phone's own long press. */
const HOLD_MS = 500
/** A finger that moves this far is scrolling. */
const SLOP = 10

/** The handlers of what is held; put `HOLDABLE` on it as well. */
export function useLongPress(
  open: () => void,
  context?: (target: EventTarget) => void,
) {
  return { ...useTouchPress(open, context), ...useKeyboardPress(context) }
}

function plainEnter(event: KeyboardEvent) {
  return (
    event.key === 'Enter' &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey
  )
}

function useKeyboardPress(context?: (target: EventTarget) => void) {
  const ok = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelOk = () => {
    clearTimeout(ok.current)
    ok.current = undefined
  }
  useEffect(() => () => clearTimeout(ok.current), [])
  return {
    onKeyDown(event: KeyboardEvent) {
      if (!context) return
      const target = event.target
      if (
        event.key === 'ContextMenu' ||
        (event.shiftKey && event.key === 'F10')
      ) {
        event.preventDefault()
        if (!event.repeat) context(target)
      } else if (plainEnter(event)) {
        // Browser remotes send Enter. Wait for release before following the link.
        event.preventDefault()
        if (!event.repeat && ok.current === undefined)
          ok.current = setTimeout(() => {
            cancelOk()
            context(target)
          }, HOLD_MS)
      }
    },
    onBlur: cancelOk,
    onKeyUp(event: KeyboardEvent) {
      if (event.key !== 'Enter' || ok.current === undefined) return
      cancelOk()
      if (event.target instanceof Element) event.target.closest('a')?.click()
    },
  }
}

function useTouchHold(open: () => void) {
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
  function onPointerDown(event: PointerEvent) {
    drop()
    if (event.pointerType !== 'touch' || !event.isPrimary) return
    press.current = {
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(answer, HOLD_MS),
      opened: false,
    }
  }
  return { press, drop, answer, onPointerDown }
}

function useTouchPress(
  open: () => void,
  context?: (target: EventTarget) => void,
) {
  const { press, drop, answer, onPointerDown } = useTouchHold(open)
  const quiet = (event: SyntheticEvent) => {
    if (press.current) event.preventDefault()
  }
  return {
    onPointerDown,
    onPointerMove(event: PointerEvent) {
      const held = press.current
      if (!held || held.opened) return
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLOP)
        drop()
    },
    onPointerCancel: drop,
    // The browser may call it a long press before the timer does.
    onContextMenu(event: SyntheticEvent) {
      if (press.current) {
        quiet(event)
        answer()
      } else if (context) {
        event.preventDefault()
        context(event.target)
      }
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
