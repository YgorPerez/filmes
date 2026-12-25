// The list that draws a title's page on the phone (#3472, spec #3469 D1), and
// what the page asks of it, whichever library is behind it. Each library has
// its component (`title-list-*.tsx`) and how it finds and reaches a row
// (`*-scroller.ts`).
import type { ReactElement, Ref } from 'react'
import type { ScrollNode } from './native-refs'
import type { PageFrame } from './page-frame'
import type { TitleRow } from './title-rows'

/** The one place that chooses. `page` is the page before any list, which
 * draws every row. Provisional: the faster on a release build stays, and the
 * others leave the phone. */
export const TITLE_LIST: 'legend' | 'flash' | 'page' = 'legend'

/** A row under the stuck tabs: the first in sight there, and how much of it,
 * 0 to 1, is above them. */
export type Place = { index: number; part: number }

export type Scroller = {
  /** The row under `over`, what covers the page's top; none before the rows
   * have a place. */
  place: (over: number) => Place | undefined
  /** Puts a row there, at once, though it may not be drawn yet. */
  to: (place: Place, over: number) => void
  /** Scrolls the page to `offset`, at once. */
  toOffset: (offset: number) => void
}

export type TitleListHandle = Scroller & {
  /** What scrolls, for the page's frame. */
  node: () => ScrollNode | null
}

export type TitleListProps = {
  ref: Ref<TitleListHandle>
  /** Over the rows, and always drawn. */
  header: ReactElement
  rows: readonly TitleRow[]
  draw: (row: TitleRow) => ReactElement
  /** Around all of it. Each side by its name: LegendList's web build, which
   * the stories run, writes these on a plain element. */
  content: {
    paddingTop: number
    paddingRight: number
    paddingBottom: number
    paddingLeft: number
    minHeight: number
  }
  onScroll: PageFrame['scrolled'] | undefined
  /** The height she sees of it. */
  onView: (height: number) => void
}

export const rowKey = (row: TitleRow) => row.key

/** An Episódio's card takes only another card's views. The rest are one of a
 * kind, and each is drawn anew. */
export const rowType = (row: TitleRow) =>
  row.kind === 'episode' ? 'episode' : 'part'

/** From the row at `index` on, the one that `offset`, down the rows, falls in. */
export function placeFrom(
  index: number,
  offset: number,
  count: number,
  spanOf: (index: number) => { y: number; height: number } | undefined,
): Place | undefined {
  for (let at = index; at < count; at++) {
    const span = spanOf(at)
    if (!span) return
    // The pixel is what a layout rounds.
    if (offset < span.y + span.height - 1 || at === count - 1)
      return {
        index: at,
        part: Math.min(1, Math.max(0, (offset - span.y) / span.height || 0)),
      }
  }
}
