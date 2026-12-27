import type { Place } from './carousel'
import type { Api } from './embla'

// Where a named row stands, for Back (#4428). Apart from the Carousel, so that
// the site's first page is no heavier for it.

/** With no scroll for this long, the row rests. */
const REST_MS = 100

/** Keeps the place of the row in `frame` until `gone`: under Embla its page,
 * else the browser's scroll of its list, which goes to its place first. */
export function followRow(
  frame: HTMLElement,
  api: Api | undefined,
  { key, start }: Place,
  gone: AbortSignal,
) {
  const list = frame.firstElementChild
  if (!list || gone.aborted) return
  const keep = () => {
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
    // It may have turned while this file loaded.
    keep()
    api.on('select', keep)
    gone.addEventListener('abort', () => api.off('select', keep))
    return
  }
  if (start && !list.scrollLeft) list.scrollTo(start, 0)
  // Once it rests: storage is no work for the frames of a swipe.
  let rest: ReturnType<typeof setTimeout> | undefined
  gone.addEventListener('abort', () => clearTimeout(rest))
  const moved = () => {
    clearTimeout(rest)
    rest = setTimeout(keep, REST_MS)
  }
  // A title tapped before that takes the page away.
  addEventListener('pagehide', keep, { signal: gone })
  list.addEventListener('scroll', moved, { passive: true, signal: gone })
}
