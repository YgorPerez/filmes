import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { cx } from './cx'

// The segmented control as links (#992): two to four views of one page
// (Filmes · Séries, Data · Nota prevista), each its own address, so the
// choice works before the JavaScript and a view is a link. It looks like
// `segmented.tsx`: the sunken track, the current one lifted and heavier,
// and says which is current with `aria-current`, not by tone alone. `go`
// opens a view without loading the page again. With `scroll`, more views
// than the phone's width holds keep one line and the track scrolls
// sideways, so they never wrap into a second row of buttons (#1044).
// With `route`, the router opens a view of the same path (#1041).
// A scrolling track fades at the edge that hides more views, and opens with
// the current one in sight (#1098): "Con…" clipped at 390px read as the
// end of the row.

export function SegmentedLinks({
  label,
  options,
  go,
  scroll = false,
  route = false,
}: {
  /** What the choice is about, for the screen reader. */
  label: string
  options: readonly {
    href: string
    label: string
    current: boolean
  }[]
  /** With the JavaScript, opens the view at `href` in place. */
  go?: (href: string) => void
  /** Each view as wide as its name, the track scrolling sideways. */
  scroll?: boolean
  /**
   * Views of the same path that the router opens too (`data-route`,
   * #1041), when there is no `go`.
   */
  route?: boolean
}) {
  const { ref, edges } = useHiddenEdges(scroll)
  return (
    <nav
      ref={ref}
      aria-label={label}
      data-more={edges || undefined}
      style={fadeOf(edges)}
      className={cx(
        'flex w-full rounded-md bg-sunken p-1 font-ui',
        scroll && 'overflow-x-auto',
      )}
    >
      {options.map((o) => (
        <a
          key={o.href}
          href={o.href}
          data-route={route || undefined}
          aria-current={o.current ? 'page' : undefined}
          onClick={go && openInPlace(go, o.href)}
          className={linkClass(scroll, o.current)}
        >
          {o.label}
        </a>
      ))}
    </nav>
  )
}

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

/** A plain click opens the view in place; with a modifier key, the
 * browser does what it always does (a new tab, a new window). */
function openInPlace(go: (href: string) => void, href: string) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(href)
  }
}

function linkClass(scroll: boolean, current: boolean) {
  return cx(
    'flex min-h-11 flex-1 items-center justify-center rounded-sm px-3 text-control-s no-underline',
    scroll && 'shrink-0 whitespace-nowrap',
    'transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-brand-ink',
    current ? 'bg-lifted font-bold text-fg' : 'text-fg-2 hover:text-fg',
  )
}
