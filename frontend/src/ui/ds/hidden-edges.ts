import { useEffect, useRef, useState } from 'react'

// The fade of a scrolling row (#1098): which edges hide more, kept as it
// scrolls, and the mask that says so. The segmented links' track and the
// Cartaz's Já vi row (#1093) use it.

type Edges = 'start' | 'end' | 'both'

const FADE = '2rem'
const FADES: Record<Edges, string> = {
  start: `linear-gradient(to right, transparent, black ${FADE})`,
  end: `linear-gradient(to left, transparent, black ${FADE})`,
  both: `linear-gradient(to right, transparent, black ${FADE}, black calc(100% - ${FADE}), transparent)`,
}

/** The mask of a scrolling row whose `edges` hide more: also the Cartaz's
 * Já vi row (#1093). */
export const fadeOf = (edges: Edges | null) =>
  edges ? { maskImage: FADES[edges] } : undefined

/** Which edges of a scrolling track hide views, kept as it scrolls and
 * resizes; the current view scrolled into sight first. Nothing before the
 * JavaScript, nor when the views fit. */
export function useHiddenEdges<T extends HTMLElement = HTMLElement>(
  scroll: boolean,
) {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState<Edges | null>(null)
  useEffect(() => {
    const track = ref.current
    if (!scroll || !track) return
    const current = track.querySelector<HTMLElement>('[aria-current]')
    if (current && current.offsetLeft + current.offsetWidth > track.clientWidth)
      track.scrollLeft =
        current.offsetLeft + current.offsetWidth - track.clientWidth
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
