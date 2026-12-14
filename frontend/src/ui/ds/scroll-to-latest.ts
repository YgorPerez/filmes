import { useLayoutEffect, useRef } from 'react'

// A chart wider than its card scrolls inside it (#611), and opens with its
// latest period in view (#1361): the right edge of the scroller sits on the
// end of the `latest` share of its width, so a phone shows December, not
// January, and the page never looks like the year stops early.

/** The ref of the scroller; `latest` is the share of the drawing, from 0
 * to 1, whose end should be in view. */
export function useScrollToLatest<T extends HTMLElement>(latest: number) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const scroller = ref.current
    if (scroller === null || scroller.scrollWidth <= scroller.clientWidth)
      return
    scroller.scrollLeft = Math.max(
      0,
      latest * scroller.scrollWidth - scroller.clientWidth,
    )
  }, [latest])
  return ref
}

/** The share of `values` up to the last one above zero; all of it when
 * none is. */
export const latestShare = (values: readonly number[]) => {
  const last = values.findLastIndex((value) => value > 0)
  return last < 0 ? 1 : (last + 1) / values.length
}
