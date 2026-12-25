// How a title's page finds and reaches a row in LegendList 3.10.0 (#3472).
import type { LegendListRef } from '@legendapp/list/react-native'
import { placeFrom, type Scroller } from './title-list.ts'

type List = Pick<
  LegendListRef,
  'anchorVisibleContent' | 'scrollToIndex' | 'scrollToOffset'
> & {
  getState: () => Pick<
    ReturnType<LegendListRef['getState']>,
    'data' | 'indexByKey' | 'positionAtIndex' | 'sizeAtIndex'
  >
}

export const legendScroller = (list: () => List | null): Scroller => ({
  place: (over) => {
    const now = list()
    // `hold: false` only reads.
    const first = now?.anchorVisibleContent({ hold: false })
    if (!now || !first) return
    const state = now.getState()
    const index = state.indexByKey(first.key)
    if (index === undefined) return
    return placeFrom(
      index,
      state.positionAtIndex(index) + first.offset + over,
      state.data.length,
      // One it never measured is out of sight.
      (at) => ({
        y: state.positionAtIndex(at),
        height: state.sizeAtIndex(at) ?? 0,
      }),
    )
  },
  to: ({ index, part }, over) => {
    const now = list()
    const height = now?.getState().sizeAtIndex(index) ?? 0
    void now?.scrollToIndex({
      index,
      animated: false,
      // Its `viewOffset` is taken from the offset.
      viewOffset: over - part * height,
      // The last row would go to the page's foot.
      viewPosition: 0,
    })
  },
  toOffset: (offset) => {
    void list()?.scrollToOffset({ offset, animated: false })
  },
})
