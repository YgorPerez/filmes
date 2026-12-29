// The reader's place in a grid whose columns change (#2942): the first item
// she sees whole stays at the same height of the screen.

/** The room of the chips that stick to the top (`ExploreHeader`). */
const STUCK = 64

export type GridPlace = {
  item: Element
  /** Where the item was on the screen. */
  top: number
  /** The item's index in its list. */
  index: number
  /** Its list draws only the rows near the screen (`VirtualGrid`), and
   * finds the item again itself. */
  virtual: boolean
}

let held: (GridPlace & { list: Element }) | null = null

/** The first item on the screen of the grids `selector` finds; none while
 * a grid still starts on the screen, since nothing over it moves. */
export function heldPlace(selector: string): GridPlace | null {
  held = null
  for (const list of document.querySelectorAll(selector)) {
    if (list.getBoundingClientRect().top >= STUCK) return null
    const items = [...list.children]
    const at = items.findIndex((each) => {
      const { top } = each.getBoundingClientRect()
      return top >= STUCK && top < window.innerHeight
    })
    const item = items[at]
    if (!item) continue
    // The item, or the last one before it, that starts a run of drawn rows
    // says its place; the list says the first one's.
    const run = items.findLastIndex(
      (each, i) => i <= at && each.hasAttribute('data-first'),
    )
    const first = Number((items[run] ?? list).getAttribute('data-first') ?? 0)
    const virtual = list.hasAttribute('data-first')
    const { top } = item.getBoundingClientRect()
    held = { item, top, index: first + at - Math.max(run, 0), virtual, list }
    return held
  }
  return null
}

/** The place kept in `list`, once: the virtual grid asks as its columns
 * change. */
export function takePlace(list: Element | null) {
  if (!held || held.list !== list) return null
  const place = held
  held = null
  return place
}

/** The frames an item has to come back and settle in, and how many of them
 * still: a slow phone measures the rows a few frames after it draws them. */
const TRIES = 90
const STILL = 15

/** What says she is moving the page herself. */
const HERS = ['wheel', 'touchmove', 'keydown'] as const

/** Whether `item` stands at `top`; scrolls there what is missing. */
function broughtTo(item: Element | null | undefined, top: number) {
  if (!item?.isConnected) return false
  const off = item.getBoundingClientRect().top - top
  if (Math.abs(off) < 1) return true
  window.scrollBy(0, off)
  return false
}

/** Scrolls until `find`'s element stands still at `top`: the rows over it are
 * measured as they are drawn. Her own scroll ends it. */
export function holdPlace(find: () => Element | null | undefined, top: number) {
  let still = 0
  let left = TRIES
  const hers = new AbortController()
  for (const event of HERS)
    window.addEventListener(event, () => hers.abort(), {
      passive: true,
      signal: hers.signal,
    })
  const step = () => {
    if (hers.signal.aborted) return
    still = broughtTo(find(), top) ? still + 1 : 0
    if (still < STILL && left-- > 0) requestAnimationFrame(step)
    else hers.abort()
  }
  step()
}
