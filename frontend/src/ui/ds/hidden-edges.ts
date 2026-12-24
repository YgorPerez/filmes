import { useEffect, useRef, useState } from 'react'

// The fade of a scrolling row (#1098): which edges hide more, kept as it scrolls, and the mask that says so. The
// segmented links' track and the Cartaz's Já vi row (#1093) use it.

type Edges = 'start' | 'end' | 'both'

const FADES: Record<Edges, (fade: string) => string> = {
  start: (fade) => `linear-gradient(to right, transparent, black ${fade})`,
  end: (fade) => `linear-gradient(to left, transparent, black ${fade})`,
  both: (fade) =>
    `linear-gradient(to right, transparent, black ${fade}, black calc(100% - ${fade}), transparent)`,
}

/** The mask of a scrolling row whose `edges` hide more: also the Cartaz's
 * Já vi row (#1093). */
export const fadeOf = (edges: Edges | null, fade = '2rem') =>
  edges ? { maskImage: FADES[edges](fade) } : undefined

/** Which edges of a scrolling track hide views, kept as it scrolls and
 * resizes; the current view scrolled into sight first, unless she scrolled
 * the track before the page hydrated (#3068). Nothing before the
 * JavaScript, nor when the views fit. */
export function useHiddenEdges<T extends HTMLElement = HTMLElement>(
  scroll: boolean,
) {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState<Edges | null>(null)
  useEffect(() => {
    const track = ref.current
    if (!scroll || !track) return
    // Measured against the track itself: `offsetLeft` counts from the
    // positioned ancestor, so a track that does not start at the page's
    // edge (beside the search, #2713) scrolled past a current view in sight.
    // A filter's resting choice ("Tanto faz") is current too, as `true`,
    // and is no view: with no kind on it scrolled the kinds away (#3172).
    const current = track.querySelector<HTMLElement>('[aria-current="page"]')
    const past = current
      ? current.getBoundingClientRect().right -
        track.getBoundingClientRect().right
      : 0
    if (past > 0 && track.scrollLeft === 0) track.scrollLeft += past
    const measure = () => {
      const start = track.scrollLeft > 1
      const end = track.scrollLeft + track.clientWidth < track.scrollWidth - 1
      setEdges(start && end ? 'both' : start ? 'start' : end ? 'end' : null)
    }
    measure()
    track.addEventListener('scroll', measure, { passive: true })
    // Absent where there is no layout (jsdom): the scroll still measures.
    const resize =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    resize?.observe(track)
    return () => {
      track.removeEventListener('scroll', measure)
      resize?.disconnect()
    }
  }, [scroll])
  return { ref, edges }
}
