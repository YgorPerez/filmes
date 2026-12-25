// A title's page on LegendList (#3472).
import {
  LegendList,
  type LegendListRef,
  type LegendListRenderItemProps,
} from '@legendapp/list/react-native'
import { useImperativeHandle, useRef } from 'react'
import { Platform } from 'react-native'
import { legendScroller } from './legend-scroller'
import type { ScrollNode } from './native-refs'
import { rowKey, rowType, type TitleListProps } from './title-list'
import type { TitleRow } from './title-rows'

/** A new one is not seen by the rows already drawn, so it comes by `extraData`. */
const drawn = ({ item, extraData }: LegendListRenderItemProps<TitleRow>) =>
  (extraData as TitleListProps['draw'])(item)

// Its web build, which only the stories run, puts what it does not know on a
// plain element, and React complains of it.
const KEYBOARD =
  Platform.OS === 'web'
    ? undefined
    : ({ keyboardShouldPersistTaps: 'handled' } as const)

export function LegendTitleList({
  ref,
  header,
  rows,
  draw,
  content,
  onScroll,
  onView,
}: TitleListProps) {
  const list = useRef<LegendListRef>(null)
  useImperativeHandle(
    ref,
    () => ({
      ...legendScroller(() => list.current),
      node: () =>
        (list.current?.getNativeScrollRef() ?? null) as ScrollNode | null,
    }),
    [],
  )
  return (
    <LegendList
      ref={list}
      data={rows}
      extraData={draw}
      renderItem={drawn}
      keyExtractor={rowKey}
      getItemType={rowType}
      // A card keeps nothing itself (#3471), so another takes its views.
      recycleItems
      // The row she looks at stays when the ones over it come, go or grow.
      maintainVisibleContentPosition
      // A card on a phone held upright, until some are measured.
      estimatedItemSize={300}
      ListHeaderComponent={header}
      style={{ flex: 1 }}
      contentContainerStyle={content}
      onScroll={onScroll}
      onLayout={(event) => onView(event.nativeEvent.layout.height)}
      {...KEYBOARD}
    />
  )
}
