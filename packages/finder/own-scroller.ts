// How a title's page finds and reaches a row in our own list (#3473). A row
// that is not drawn has its room on the page, so each stands where these
// heights say.
import { placeFrom, type Scroller } from './title-list.ts'

export type OwnRows = {
  /** Where the rows start on the page, and how far down it is. */
  top: number
  offset: number
  heights: readonly number[]
}

export function ownScroller(
  rows: () => OwnRows | null | undefined,
  toOffset: (offset: number) => void,
): Scroller {
  const topOf = ({ top, heights }: OwnRows, index: number) =>
    heights.slice(0, index).reduce((sum, height) => sum + height, top)
  return {
    place: (over) => {
      const now = rows()
      if (!now) return
      let y = now.top
      const spans = now.heights.map((height) => {
        const span = { y, height }
        y += height
        return span
      })
      return placeFrom(0, now.offset + over, spans.length, (at) => spans[at])
    },
    to: ({ index, part }, over) => {
      const now = rows()
      if (now)
        toOffset(topOf(now, index) + part * (now.heights[index] ?? 0) - over)
    },
    toOffset,
  }
}
