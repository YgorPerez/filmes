import { useLayoutEffect, useRef } from 'react'

/** For the place of what comes after "Tentar de novo": once it `came`, the
 * place takes the focus, for the button that had it is gone. Not when she has
 * taken it elsewhere. */
export function useTakeFocus(came = true) {
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!came) return
    const { activeElement, body } = document
    if (activeElement === null || activeElement === body)
      place.current?.focus({ preventScroll: true })
  }, [came])
  return place
}
