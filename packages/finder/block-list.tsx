// Hundreds of posters or rows on a page of the phone and the TV (#2983, #3195): a page of the app scrolls as one, so only
// the blocks near the screen are drawn, and the others keep their room, all of the ones in a row in one view: a step of
// the remote costs the same in a page of 20 and in one of 1,180 (#3473).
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

/** A block near the screen. */
const Drawn = memo(function Drawn<T>({
  block,
  draw,
  measured,
  focused,
}: {
  block: Block<T>
  draw: (block: Block<T>) => ReactNode
  measured: (key: string, height: number) => void
  focused: (key: string) => void
}) {
  return (
    <View
      onLayout={({ nativeEvent }) =>
        measured(block.key, nativeEvent.layout.height)
      }
      onFocus={() => focused(block.key)}
    >
      {draw(block)}
    </View>
  )
}) as <T>(props: {
  block: Block<T>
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
  light = false,
) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const box = useRef<ViewNode>(null)
  const [heights] = useState(() => new Map<string, number>())
  const place = useRef({ top: 0, offset: 0 })
  const held = useRef<string>(undefined)
  const [shown, show] = useState(!light)
  // The heights known when they last changed: the ones not drawn have theirs since.
  const [{ drawn, known }, setDrawn] = useState<{
    drawn: readonly [number, number, number]
    known: ReadonlyMap<string, number>
  }>({ drawn: [0, 1, -1], known: heights })
  const tall = useCallback(
    () => blocks.map((block) => heights.get(block.key) ?? roomOf(block)),
    [blocks, heights, roomOf],
  )
  const settle = useCallback(() => {
    const from = place.current.offset - place.current.top
    const [first, last] = blocksInView(
      tall(),
      shown ? from - height * 1.5 : from,
      from + height * (shown ? 2.5 : 1),
    )
    const has = blocks.findIndex(({ key }) => key === held.current)
    const next = [first, last, has >= first && has <= last ? -1 : has] as const
    setDrawn((now) =>
      now.drawn.every((at, i) => at === next[i])
        ? now
        : { drawn: next, known: new Map(heights) },
    )
  }, [blocks, height, heights, shown, tall])
  useEffect(() => {
    if (shown) return
    // The first frame asked for comes before the first draw is on the screen.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => show(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [shown])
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
    known,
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
  light,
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
  /** Only a screen of them is drawn at first, and the ones around it once she sees it (#3967). */
  light?: boolean
  /** Says where they stand. */
  ref?: Ref<() => OwnRows>
}) {
  const { box, drawn, known, ends, placed, measured, focused, rows } = useDrawn(
    blocks,
    roomOf,
    start,
    light,
  )
  useImperativeHandle(ref, () => rows)
  useEffect(() => {
    if (ends) reachEnd?.()
  }, [ends, reachEnd])
  const room = (key: string, from: number, to: number) => {
    const height = blocks
      .slice(from, to)
      .reduce((sum, each) => sum + (known.get(each.key) ?? roomOf(each)), 0)
    return height > 0 ? [<View key={key} style={{ height }} />] : []
  }
  const shown = blocks.flatMap((block, at) =>
    (at >= drawn[0] && at <= drawn[1]) || at === drawn[2] || at === landing
      ? [{ block, at }]
      : [],
  )
  const all = [
    ...shown.flatMap(({ block, at }, index) => [
      // Named by the block beside it, so it is another view once that changes. A
      // card drawn before never changes places, which would take the remote from
      // it. And when she outruns the cards, the room is the first view in sight,
      // by which Android holds the page: the same one, pushed down by each card
      // drawn over it, took the page with it to the end of the list.
      ...room('over ' + block.key, (shown[index - 1]?.at ?? -1) + 1, at),
      <Drawn
        key={block.key}
        block={block}
        draw={draw}
        measured={measured}
        focused={focused}
      />,
    ]),
    ...room(
      'under ' + shown.at(-1)?.block.key,
      (shown.at(-1)?.at ?? -1) + 1,
      blocks.length,
    ),
  ]
  if (start !== undefined) return all
  return (
    <View ref={box} onLayout={placed}>
      {all}
    </View>
  )
}
