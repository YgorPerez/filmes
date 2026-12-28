// The TV's two columns (#3966): lines at the left and, at the right, what the
// one the remote rests on says. The right one changes by itself, with no OK.
// Right goes into it, on the piece she was on; Left and Back come out to its
// line, and Back from the lines leaves. Each column scrolls by itself. The
// sections of a title stand in them (`title-sections.tsx`).
import {
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ScrollView, TVFocusGuideView, View } from 'react-native'
import { BlockList } from './block-list'
import { blocksOf } from './blocks'
import { lineRest } from './line-rest'
import type { FocusGuide, ViewNode } from './native-refs'
import { pageFrame } from './page-frame'
import { PageSkeleton } from './page-skeleton'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { focusFoot, focusRoom, PageFrameContext } from './use-landing'
import { usePageBack } from './use-page-back'
import { useViewport } from './viewport-root'
import { pageRoom, pageWidth } from './viewport'

export type ColumnLine<Key> = {
  key: Key
  name: string
  /** A short word on what it has, under the name. */
  detail?: string
}

/** A column's own scroll, which a long list in it draws by (`BlockList`).
 * Back and the way back from the menu are still the page's. */
function useColumnFrame() {
  const page = use(PageFrameContext)
  const [own] = useState(pageFrame)
  return useMemo(
    () => (page ? { ...own, closes: page.closes, rest: page.rest } : own),
    [page, own],
  )
}

function Column({
  children,
  pad,
}: {
  children: ReactNode
  /** The room over it, and at its sides for what a piece draws past it. */
  pad: { paddingTop: number; paddingHorizontal: number }
}) {
  const frame = useColumnFrame()
  const { attach, scrolled } = frame
  const sizes = useRef({ view: 0, content: 0 })
  // A scroll with nothing to press in it takes the remote and shows no ring:
  // one that has all of it in sight does not scroll.
  const [scrolls, setScrolls] = useState(false)
  const measured = (part: 'view' | 'content', height: number) => {
    sizes.current[part] = height
    setScrolls(sizes.current.content > sizes.current.view + 1)
  }
  return (
    <PageFrameContext value={frame}>
      <ScrollView
        ref={attach}
        onScroll={scrolled}
        scrollEventThrottle={16}
        fadingEdgeLength={focusRoom}
        scrollEnabled={scrolls}
        onLayout={({ nativeEvent }) =>
          measured('view', nativeEvent.layout.height)
        }
        onContentSizeChange={(_, height) => measured('content', height)}
        style={{ marginHorizontal: -pad.paddingHorizontal }}
        contentContainerStyle={{ ...pad, paddingBottom: focusFoot ?? 40 }}
      >
        {children}
      </ScrollView>
    </PageFrameContext>
  )
}

export function TvColumns<Key extends string | number>({
  title,
  lines,
  opening,
  leave,
  leftContent,
  children,
}: {
  /** Whose lines they are, over them. */
  title: string
  lines: readonly ColumnLine<Key>[]
  /** The line it opens on, with the remote. */
  opening: Key
  /** Back, from the lines. */
  leave: () => void
  /** The remote left the content, ending any return to a specific credit. */
  leftContent?: () => void
  /** What a line says at the right. With nothing yet, a skeleton stands
   * there. */
  children: (line: Key) => ReactNode
}) {
  const page = use(PageFrameContext)
  const { width } = useViewport()
  const { paddingHorizontal, paddingTop } = pageRoom(
    pageWidth(width, true),
    true,
    'film',
  )
  const [first] = useState(opening)
  const [chosen, choose] = useState(opening)
  // Times she pressed OK: the remote goes in once the line's own is there.
  const [pressed, press] = useState(0)
  const open = lines.some(({ key }) => key === chosen) ? chosen : lines[0]!.key
  const [rest] = useState(() => lineRest<Key>(choose))
  useEffect(() => rest.stop, [rest])
  const nodes = useRef(new Map<Key, ViewNode>())
  const column = useRef<FocusGuide>(null)
  const beside = useRef<FocusGuide>(null)
  const inside = useRef(false)
  const comeOut = useEffectEvent(() =>
    nodes.current.get(open)?.requestTVFocus(),
  )
  // Left, and the way in from the menu, come to the line that is open.
  useEffect(() => {
    const line = nodes.current.get(open)
    if (line) column.current?.setDestinations([line])
  }, [open])
  useEffect(() => {
    if (pressed) (beside.current as ViewNode | null)?.requestTVFocus()
  }, [pressed])
  const said = children(open)
  const waiting = !said
  // What she was on went away to be read again.
  useEffect(() => {
    if (waiting && inside.current) comeOut()
  }, [waiting])
  usePageBack(true, () => {
    if (inside.current) nodes.current.get(open)?.requestTVFocus()
    else leave()
  })
  const pad = { paddingTop, paddingHorizontal: 8 }
  return (
    <View
      className="flex-1 flex-row gap-7 bg-canvas"
      style={{ paddingHorizontal }}
    >
      {/* Up and Down stay in a column: only Left and Right cross. */}
      <TVFocusGuideView
        ref={column}
        testID="columns-lines"
        trapFocusUp
        trapFocusDown
        style={{ width: 208 }}
      >
        <Column pad={pad}>
          <View className="gap-1">
            <Text role="heading" className="px-3.5 pb-2 text-body-m text-fg-2">
              {title}
            </Text>
            {lines.map(({ key, name, detail }) => (
              // Until a line opens, what is beside it is another's, and Right
              // does not go there.
              <TVFocusGuideView
                key={key}
                trapFocusRight={waiting || key !== open}
              >
                <Button
                  ref={(node) => {
                    if (node) nodes.current.set(key, node as ViewNode)
                    else nodes.current.delete(key)
                  }}
                  testID={'columns/' + key}
                  variant="quiet"
                  focusable
                  selected={key === open}
                  hasTVPreferredFocus={key === first}
                  accessibilityLabel={[name, detail].filter(Boolean).join(', ')}
                  aria-selected={key === open}
                  onFocus={() => {
                    if (inside.current) leftContent?.()
                    inside.current = false
                    const line = nodes.current.get(key)
                    if (line) page?.rest(line)
                    if (key === open) rest.stop()
                    else rest.on(key)
                  }}
                  onBlur={rest.stop}
                  onPress={() => {
                    rest.stop()
                    choose(key)
                    press((times) => times + 1)
                  }}
                  className="m-[-3px] px-3.5"
                >
                  <Text>{name}</Text>
                  {!!detail && (
                    <Text className="text-body-m text-fg-2">{detail}</Text>
                  )}
                </Button>
              </TVFocusGuideView>
            ))}
          </View>
        </Column>
      </TVFocusGuideView>
      <TVFocusGuideView
        ref={beside}
        testID="columns-content"
        autoFocus={!waiting}
        trapFocusUp
        trapFocusDown
        trapFocusRight
        onFocus={() => {
          inside.current = true
        }}
        style={{ flex: 1 }}
      >
        {/* Each line's starts at its top. */}
        <Column key={open} pad={pad}>
          {said || <PageSkeleton tv shape="text" poster={0} />}
        </Column>
      </TVFocusGuideView>
    </View>
  )
}

/** Keep the row containing a returning credit mounted even far below the fold. */
export function TvColumnGrid<T>({
  items,
  across,
  height,
  landing = -1,
  children,
}: {
  items: readonly T[]
  across: number
  height: number
  landing?: number
  children: (item: T) => ReactNode
}) {
  const lines = useMemo(() => blocksOf(items, across), [items, across])
  return (
    <BlockList
      blocks={lines}
      landing={Math.floor(landing / across)}
      roomOf={() => height}
      draw={({ items }) => (
        <View className="flex-row pb-4">{items.map(children)}</View>
      )}
    />
  )
}
