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
import { focusRoom } from './use-landing'

/** A new one is not seen by the rows already drawn, so it comes by `extraData`. */
const drawn = ({ item, extraData }: LegendListRenderItemProps<TitleRow>) =>
  (extraData as TitleListProps['draw'])(item)

// Its web build, which only the stories run, puts what it does not know on a
// plain element, and React complains of it.
const NATIVE =
  Platform.OS === 'web'
    ? undefined
    : ({
        keyboardShouldPersistTaps: 'handled',
        fadingEdgeLength: focusRoom,
      } as const)

export function LegendTitleList({
  ref,
  header,
  rows,
  draw,
  content,
  onScroll,
  onView,
  remote,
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
      // 250 on the phone, its own. A row the remote is to land on stays drawn.
      drawDistance={remote?.ahead}
      alwaysRender={remote?.landing ? { keys: [remote.landing] } : undefined}
      {...NATIVE}
    />
  )
}
