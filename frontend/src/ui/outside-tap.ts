import { useEffect, useEffectEvent, type RefObject } from 'react'

const STEPS = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
] as const

/** A tap or click outside `inside` closes it and does nothing else (#2891):
 * no pause, seek, button or link under it hears the tap, on the picture or
 * on the page. A press that turns into a scroll, or that starts inside, does
 * not close; a key pressed on a control outside still acts. */
export function useOutsideTap(
  inside: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const close = useEffectEvent(onClose)
  useEffect(() => {
    let outside = false
    const take = (event: MouseEvent) => {
      const element = inside.current
      if (event.type === 'pointerdown')
        outside =
          event.button === 0 &&
          element !== null &&
          !event.composedPath().includes(element)
      // A click with no press behind it (`detail` 0) comes from the keyboard.
      if (!outside || (event.type === 'click' && !event.detail)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.type === 'click') close()
    }
    // On the window, before the player's gestures and the page's own.
    for (const step of STEPS) window.addEventListener(step, take, true)
    return () => {
      for (const step of STEPS) window.removeEventListener(step, take, true)
    }
  }, [inside])
}
