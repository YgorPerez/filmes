// Hundreds of posters or rows on a page of the phone and the TV (#2983, #3195): a page of the app scrolls as one, so only
// the blocks near the screen are drawn, and the others keep their room.
import {
  memo,
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { View } from 'react-native'
import { blocksInView, type Block } from './blocks'
import type { ViewNode } from './native-refs'
import type { OwnRows } from './own-scroller'
import { PageFrameContext } from './use-landing'
import { useViewport } from './viewport-root'

/** A block, or the room it takes while it is far from the screen. */
const Drawn = memo(function Drawn<T>({
  block,
  shown,
  room,
  draw,
  measured,
  focused,
}: {
  block: Block<T>
  shown: boolean
  /** Its height before it was ever drawn. */
  room: number
  draw: (block: Block<T>) => ReactNode
  measured: (key: string, height: number) => void
  focused: (key: string) => void
}) {
  const [height, setHeight] = useState<number>()
  if (!shown) return <View style={{ height: height ?? room }} />
  return (
    <View
      onLayout={({ nativeEvent }) => {
        setHeight(nativeEvent.layout.height)
        measured(block.key, nativeEvent.layout.height)
      }}
      onFocus={() => focused(block.key)}
    >
      {draw(block)}
    </View>
  )
}) as <T>(props: {
  block: Block<T>
  shown: boolean
  room: number
  draw: (block: Block<T>) => ReactNode
  measured: (key: string, height: number) => void
  focused: (key: string) => void
}) => ReactNode

/** Which blocks are drawn: the ones on the screen and a screen and a half around it, and the one that had the focus last,
 * wherever it is, since Android sends the remote to the screen's corner when the piece it is on leaves (#3473). Off a
 * page that says where it is (a sheet), all of them. */
function useDrawn<T>(
  blocks: readonly Block<T>[],
  roomOf: (block: Block<T>) => number,
  start?: number,
) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const box = useRef<ViewNode>(null)
  const [heights] = useState(() => new Map<string, number>())
  const place = useRef({ top: 0, offset: 0 })
  const held = useRef<string>(undefined)
  const [drawn, setDrawn] = useState<readonly [number, number, number]>([
    0, 1, -1,
  ])
  const tall = useCallback(
    () => blocks.map((block) => heights.get(block.key) ?? roomOf(block)),
    [blocks, heights, roomOf],
  )
  const settle = useCallback(() => {
    const from = place.current.offset - place.current.top
    const [first, last] = blocksInView(
      tall(),
      from - height * 1.5,
      from + height * 2.5,
    )
    const has = blocks.findIndex(({ key }) => key === held.current)
    const next = [first, last, has >= first && has <= last ? -1 : has] as const
    setDrawn((now) => (now.every((at, i) => at === next[i]) ? now : next))
  }, [blocks, height, tall])
  useEffect(() => {
    if (start !== undefined) place.current.top = start
    settle()
    return frame?.watch((offset) => {
      place.current.offset = offset
      settle()
    })
  }, [frame, settle, start])
  return {
    box,
    drawn: frame ? drawn : ([0, blocks.length - 1, -1] as const),
    /** Where the blocks stand, drawn or not. */
    rows: (): OwnRows => ({ ...place.current, heights: tall() }),
    focused: useCallback((key: string) => {
      held.current = key
    }, []),
    /** Whether the end of what she read is close. */
    ends: !!frame && drawn[1] >= blocks.length - 1,
    placed: () => {
      if (!box.current) return
      frame?.keep(box.current, (offset, top) => {
        place.current = { top, offset }
        settle()
        return offset
      })
    },
    measured: useCallback(
      (key: string, tall: number) => {
        heights.set(key, tall)
        settle()
      },
      [heights, settle],
    ),
  }
}

/** `blocks` one under the other. `draw` and `roomOf` stay the same function while what they draw does. */
export function BlockList<T>({
  blocks,
  roomOf,
  draw,
  reachEnd,
  landing = -1,
  start,
  ref,
}: {
  blocks: readonly Block<T>[]
  /** A guess at a block's height, before it is drawn. */
  roomOf: (block: Block<T>) => number
  draw: (block: Block<T>) => ReactNode
  /** The end of what she read is near. Another one after each page, so an end still near then calls the next. */
  reachEnd?: () => void
  /** The block the remote comes back to, drawn wherever the page is. */
  landing?: number
  /** Where the blocks start, on a page they are right in: then no view is around them, so Android can hold the page by
   * the one she looks at while others change (`maintainVisibleContentPosition`). */
  start?: number
  /** Says where they stand. */
  ref?: Ref<() => OwnRows>
}) {
  const { box, drawn, ends, placed, measured, focused, rows } = useDrawn(
    blocks,
    roomOf,
    start,
  )
  useImperativeHandle(ref, () => rows)
  useEffect(() => {
    if (ends) reachEnd?.()
  }, [ends, reachEnd])
  const all = blocks.map((block, at) => (
    <Drawn
      key={block.key}
      block={block}
      shown={
        (at >= drawn[0] && at <= drawn[1]) || at === drawn[2] || at === landing
      }
      room={roomOf(block)}
      draw={draw}
      measured={measured}
      focused={focused}
    />
  ))
  if (start !== undefined) return all
  return (
    <View ref={box} onLayout={placed}>
      {all}
    </View>
  )
}
