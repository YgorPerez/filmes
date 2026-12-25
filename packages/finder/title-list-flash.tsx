// A title's page on FlashList (#3472). It recycles by itself: the views of a
// card that leaves go to the next one of its type.
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { useImperativeHandle, useRef } from 'react'
import { flashScroller } from './flash-scroller'
import type { ScrollNode } from './native-refs'
import { rowKey, rowType, type TitleListProps } from './title-list'
import type { TitleRow } from './title-rows'
import { focusRoom } from './use-landing'

export function FlashTitleList({
  ref,
  header,
  rows,
  draw,
  content,
  onScroll,
  onView,
  remote,
}: TitleListProps) {
  const list = useRef<FlashListRef<TitleRow>>(null)
  useImperativeHandle(
    ref,
    () => ({
      ...flashScroller(() => list.current),
      node: () =>
        (list.current?.getNativeScrollRef() ?? null) as ScrollNode | null,
    }),
    [],
  )
  return (
    <FlashList
      ref={list}
      data={rows}
      renderItem={({ item }) => draw(item)}
      keyExtractor={rowKey}
      getItemType={rowType}
      // In a jump it draws every card it expects to pass, and with no limit it
      // would keep them all for as long as the page is open.
      maxItemsInRecyclePool={10}
      ListHeaderComponent={header}
      contentContainerStyle={content}
      keyboardShouldPersistTaps="handled"
      onScroll={onScroll}
      scrollEventThrottle={16}
      fadingEdgeLength={focusRoom}
      // 250 on the phone, its own.
      drawDistance={remote?.ahead}
      onLayout={(event) => onView(event.nativeEvent.layout.height)}
    />
  )
}
