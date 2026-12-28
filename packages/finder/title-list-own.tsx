// A title's page on our own list (#3473, spec #3469 D4), the one of the Diário
// (`block-list.tsx`): each row is a block, drawn while it is near what she sees,
// with its room kept while it is not. A row's views are its own: none is given
// to another, and the one with the remote stays.
import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ScrollView, View } from 'react-native'
import { BlockList } from './block-list'
import type { Block } from './blocks'
import type { ScrollNode } from './native-refs'
import { ownScroller, type OwnRows } from './own-scroller'
import type { TitleListProps } from './title-list'
import type { TitleRow } from './title-rows'
import { focusRoom } from './use-landing'

/** The room of a row until a card says how tall they are. */
const ROOM = 200

export function OwnTitleList({
  ref,
  header,
  rows,
  draw,
  content,
  onScroll,
  onView,
  remote,
}: TitleListProps) {
  const page = useRef<ScrollNode>(null)
  const stand = useRef<() => OwnRows>(null)
  useImperativeHandle(
    ref,
    () => ({
      ...ownScroller(
        () => stand.current?.(),
        // Android runs a scroll before the rows drawn with it are there.
        (y) => {
          requestAnimationFrame(() =>
            page.current?.scrollTo({ y, animated: false }),
          )
        },
      ),
      node: () => page.current,
    }),
    [],
  )
  // Where the rows start: under the header.
  const [start, setStart] = useState(0)
  // Those before the one she goes to, drawn or not, say where it is.
  const [card, setCard] = useState<number>()
  const roomOf = useCallback(() => card ?? ROOM, [card])
  const blocks = useMemo(
    () => rows.map((row): Block<TitleRow> => ({ key: row.key, items: [row] })),
    [rows],
  )
  return (
    <ScrollView
      ref={page}
      keyboardShouldPersistTaps="handled"
      onScroll={onScroll}
      scrollEventThrottle={16}
      fadingEdgeLength={focusRoom}
      // The row she looks at stays when one over it takes another height.
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      contentContainerStyle={{ ...content, flexGrow: 1 }}
      onLayout={(event) => onView(event.nativeEvent.layout.height)}
    >
      <View
        onLayout={({ nativeEvent: { layout } }) =>
          setStart(layout.y + layout.height)
        }
      >
        {header}
      </View>
      <BlockList
        ref={stand}
        start={start}
        light
        blocks={blocks}
        roomOf={roomOf}
        draw={({ items: [row] }) => (
          <View
            onLayout={
              // The first has another room over it.
              card === undefined && row!.kind === 'episode' && !row!.first
                ? ({ nativeEvent: { layout } }) => setCard(layout.height)
                : undefined
            }
          >
            {draw(row!)}
          </View>
        )}
        landing={rows.findIndex(({ key }) => key === remote?.landing)}
      />
    </ScrollView>
  )
}
