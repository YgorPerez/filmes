import type { Place } from './carousel'
import type { Api } from './embla'

// What a named row does beyond moving (#4428): its next page's pictures and
// its place for Back. Apart from the Carousel, so that the site's first page
// is no heavier for it.

/** With no scroll for this long, the row rests. */
const REST_MS = 100

/** Asks for the pictures of the page after the one `row` shows: a lazy one
 * waits to be in sight, and each page came with blank cards. */
function loadAhead(row: Element) {
  const { right, width } = row.getBoundingClientRect()
  for (const picture of row.querySelectorAll('img'))
    if (picture.getBoundingClientRect().left < right + width)
      picture.loading = 'eager'
}

/** Follows the row in `frame` until `gone`: under Embla by its pages, else by
 * the browser's scroll of its list, which goes to its place first. */
export function followRow(
  frame: HTMLElement,
  api: Api | undefined,
  { key, start }: Place,
  gone: AbortSignal,
) {
  const list = frame.firstElementChild
  if (!list || gone.aborted) return
  const keep = () => {
    loadAhead(frame)
    try {
      sessionStorage.setItem(
        key,
        String(api ? api.selectedScrollSnap() : list.scrollLeft),
      )
    } catch {
      // The browser refuses storage: the row starts over.
    }
  }
  if (api) {
    keep()
    api.on('select', keep).on('settle', keep).on('reInit', keep)
    gone.addEventListener('abort', () =>
      api.off('select', keep).off('settle', keep).off('reInit', keep),
    )
    return
  }
  if (start && !list.scrollLeft) list.scrollTo(start, 0)
  // One below the fold waits for its turn.
  const sight = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) loadAhead(frame)
  })
  sight.observe(frame)
  // Once it rests: `keep` reads the place of every card.
  let rest: ReturnType<typeof setTimeout> | undefined
  gone.addEventListener('abort', () => {
    sight.disconnect()
    clearTimeout(rest)
  })
  const moved = () => {
    clearTimeout(rest)
    rest = setTimeout(keep, REST_MS)
  }
  list.addEventListener('scroll', moved, { passive: true, signal: gone })
}
