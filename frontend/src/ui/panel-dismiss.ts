import { useEffect, useEffectEvent, type RefObject } from 'react'

const STEPS = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
] as const

/** A sheet over it (Relatar problema), or the list of the player's keys, which
 * leaves it `inert`, takes its own taps and Esc. */
export const covered = (inside?: HTMLElement | null) =>
  inside?.hasAttribute('inert') ||
  document.querySelector('[data-slot="sheet-content"][open]') !== null

/** Esc, or a tap or click outside `inside`, closes it and does nothing else
 * (#2891): no pause, seek, button or link under it hears the tap, on the
 * picture or on the page. A press that turns into a scroll, or that starts
 * inside, does not close; any other key on a control outside still acts. Esc
 * closes it wherever the focus is: a refused choice leaves the list and takes
 * the focus with it. */
export function usePanelDismiss(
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
          !covered(element) &&
          !event.composedPath().includes(element)
      // A click with no press behind it (`detail` 0) comes from the keyboard.
      if (!outside || (event.type === 'click' && !event.detail)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.type === 'click') close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || covered(inside.current)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    }
    // On the window, before the player's gestures and the page's own.
    for (const step of STEPS) window.addEventListener(step, take, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      for (const step of STEPS) window.removeEventListener(step, take, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [inside])
}
