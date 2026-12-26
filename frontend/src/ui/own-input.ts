import { useEffect, useEffectEvent, type RefObject } from 'react'

/** Keeps her keys and taps from the player, which hears every one inside
 * it: a tap on a dialog would play the film. Esc closes here, on its way in:
 * once a turned phone draws the player's panel again, Chrome gives the
 * dialog's own `cancel` to that newer one. */
export function useOwnInput(
  box: RefObject<HTMLDivElement | null>,
  onClose: () => void,
) {
  const close = useEffectEvent(onClose)
  useEffect(() => {
    const element = box.current
    const over = new AbortController()
    const { signal } = over
    const stop = (event: Event) => event.stopPropagation()
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    element?.addEventListener('keydown', escape, { capture: true, signal })
    element?.addEventListener('keydown', stop, { signal })
    element?.addEventListener('pointerdown', stop, { signal })
    element?.addEventListener('pointerup', stop, { signal })
    return () => over.abort()
  }, [box])
}
