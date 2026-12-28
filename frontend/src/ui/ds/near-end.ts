import { useEffect, useState } from 'react'

/** Calls `ask` when the element the ref is on comes on screen, or within
 * `ahead` of it. */
export function useInSight(ask: (() => void) | undefined, ahead = '0px') {
  const [node, setNode] = useState<Element | null>(null)
  useEffect(() => {
    if (!node || !ask) return
    const observer = new IntersectionObserver(
      (entries) => {
        // A busy page tells several changes in one call: the first may be from
        // before it came on screen (#4139).
        if (entries.some((entry) => entry.isIntersecting)) ask()
      },
      // A sheet scrolls on its own, where `rootMargin` counts for nothing.
      { rootMargin: `${ahead} 0px`, scrollMargin: `${ahead} 0px` },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, ask, ahead])
  return setNode
}

/** How far from the screen a section of a title's page asks for what it shows:
 * its list, or the pictures of a list it has. */
export const NEAR_SECTION = '600px'

/** The same, a few lines of posters before the end of a list, so scrolling
 * seldom meets it. */
export const useNearEnd = (ask: (() => void) | undefined) =>
  useInSight(ask, '1600px')
