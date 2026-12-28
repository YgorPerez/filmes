// How a title's page finds and reaches a row in FlashList 2.3.3 (#3472).
import type { FlashListRef } from '@shopify/flash-list'
import { placeFrom, type Scroller } from './title-list.ts'

type List = Pick<
  FlashListRef<unknown>,
  | 'getLayout'
  | 'getFirstItemOffset'
  | 'getWindowSize'
  | 'getAbsoluteLastScrollOffset'
  | 'computeVisibleIndices'
  | 'scrollToIndex'
  | 'scrollToOffset'
> & { props: { data?: readonly unknown[] | null } }

export const flashScroller = (list: () => List | null): Scroller => ({
  place: (over) => {
    const now = list()
    const count = now?.props.data?.length
    // It throws while the list has no layout.
    if (!now || !count || !now.getLayout(0)) return
    return placeFrom(
      Math.max(0, now.computeVisibleIndices().startIndex),
      now.getAbsoluteLastScrollOffset() + over - now.getFirstItemOffset(),
      count,
      (index) => now.getLayout(index),
    )
  },
  to: ({ index, part }, over) => {
    const now = list()
    const into = part * (now?.getLayout(index)?.height ?? 0)
    // Its `viewOffset` adds to the offset.
    void now?.scrollToIndex({
      index,
      animated: false,
      viewOffset: into - over,
    })
  },
  wide: () => {
    const now = list()
    return now?.getLayout(0) && now.getWindowSize().width
  },
  toOffset: (offset) => list()?.scrollToOffset({ offset, animated: false }),
})
