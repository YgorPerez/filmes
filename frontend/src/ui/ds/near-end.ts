import { useEffect, useState } from 'react'

/** How far from the screen the end calls the next page: a few lines of posters, so scrolling seldom meets it. */
const AHEAD = '1600px'

/** Calls `ask` when the element the ref is on is near the screen. */
export function useNearEnd(ask: (() => void) | undefined) {
  const [end, setEnd] = useState<Element | null>(null)
  useEffect(() => {
    if (!end || !ask) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) ask()
      },
      { rootMargin: `${AHEAD} 0px` },
    )
    observer.observe(end)
    return () => observer.disconnect()
  }, [end, ask])
  return setEnd
}
