// Hundreds of posters or rows on a page of the phone and the TV (#2983, #3195): a page of the app scrolls as one, so only
// the blocks near the screen are drawn, and the others keep their room.
import {
  memo,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { View } from 'react-native'
import { blocksInView, type DiaryBlock } from './diary-blocks'
import type { ViewNode } from './native-refs'
import { PageFrameContext } from './use-landing'
import { useViewport } from './viewport-root'

/** A block, or the room it takes while it is far from the screen. */
const Block = memo(function Block<T>({
  block,
  shown,
  room,
  draw,
  measured,
}: {
  block: DiaryBlock<T>
  shown: boolean
  /** Its height before it was ever drawn. */
  room: number
  draw: (block: DiaryBlock<T>) => ReactNode
  measured: (key: string, height: number) => void
}) {
  const [height, setHeight] = useState<number>()
  if (!shown) return <View style={{ height: height ?? room }} />
  return (
    <View
      onLayout={({ nativeEvent }) => {
        setHeight(nativeEvent.layout.height)
        measured(block.key, nativeEvent.layout.height)
      }}
    >
      {draw(block)}
    </View>
  )
}) as <T>(props: {
  block: DiaryBlock<T>
  shown: boolean
  room: number
  draw: (block: DiaryBlock<T>) => ReactNode
  measured: (key: string, height: number) => void
}) => ReactNode

/** Which blocks are drawn: the ones on the screen and a screen and a half around it. Off a page that says where it is
 * (a sheet), all of them. */
function useDrawn<T>(
  blocks: readonly DiaryBlock<T>[],
  roomOf: (block: DiaryBlock<T>) => number,
) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const box = useRef<ViewNode>(null)
  const [heights] = useState(() => new Map<string, number>())
  const place = useRef({ top: 0, offset: 0 })
  const [drawn, setDrawn] = useState<readonly [number, number]>([0, 1])
  const settle = useCallback(() => {
    const from = place.current.offset - place.current.top
    const next = blocksInView(
      blocks.map((block) => heights.get(block.key) ?? roomOf(block)),
      from - height * 1.5,
      from + height * 2.5,
    )
    setDrawn((now) => (now[0] === next[0] && now[1] === next[1] ? now : next))
  }, [blocks, heights, height, roomOf])
  useEffect(() => {
    settle()
    return frame?.watch((offset) => {
      place.current.offset = offset
      settle()
    })
  }, [frame, settle])
  return {
    box,
    drawn: frame ? drawn : ([0, blocks.length - 1] as const),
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
}: {
  blocks: readonly DiaryBlock<T>[]
  /** A guess at a block's height, before it is drawn. */
  roomOf: (block: DiaryBlock<T>) => number
  draw: (block: DiaryBlock<T>) => ReactNode
  /** The end of what she read is near. Another one after each page, so an end still near then calls the next. */
  reachEnd?: () => void
  /** The block the remote comes back to, drawn wherever the page is. */
  landing?: number
}) {
  const { box, drawn, ends, placed, measured } = useDrawn(blocks, roomOf)
  useEffect(() => {
    if (ends) reachEnd?.()
  }, [ends, reachEnd])
  return (
    <View ref={box} onLayout={placed}>
      {blocks.map((block, at) => (
        <Block
          key={block.key}
          block={block}
          shown={(at >= drawn[0] && at <= drawn[1]) || at === landing}
          room={roomOf(block)}
          draw={draw}
          measured={measured}
        />
      ))}
    </View>
  )
}
