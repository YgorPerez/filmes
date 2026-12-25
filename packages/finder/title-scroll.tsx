// How a title's page scrolls (#2975, map #2937 D25): what is over the tabs, the
// tabs, and the part one of them opens. On the phone the tabs stay at the top.
// On the TV they scroll with the page: the remote gets back to them row by
// row, and Android brings the row it reaches to the page's own top, which a
// bar would cover.
import { createContext, use, useRef, useState, type ReactNode } from 'react'
import {
  ScrollView,
  TVFocusGuideView,
  View,
  type ViewStyle,
} from 'react-native'
import { TITLE_TABS, type TitleTab } from './title-page'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Text } from './ui/text'
import { focusRoom, PageFrameContext } from './use-landing'

/** The room under the stuck tabs, for what the page scrolls to. */
export const TABS_ROOM = 56

const GAP = 16

/** Whether the part around it is the one open. */
const Open = createContext<TitleTab | undefined>(undefined)

/** One part of the page. It stays while another is open: what she opened in
 * it is as she left it, and nothing in it takes the remote. */
export function TitlePart({
  name,
  children,
}: {
  name: TitleTab
  children: ReactNode
}) {
  return (
    <View
      testID={'title-part-' + name}
      className={use(Open) === name ? 'gap-section' : 'hidden'}
    >
      {children}
    </View>
  )
}

/** How the tabs, once stuck, open a part right under them: the page goes back
 * up to the part's start, and a short one is as tall as the room it has, or
 * the page would jump to its own top. */
function useStuckTabs(room: number) {
  const frame = use(PageFrameContext)
  const start = useRef(0)
  const height = useRef(0)
  const [held, hold] = useState(0)
  return {
    held,
    head: (bottom: number) => {
      start.current = bottom + GAP
    },
    view: (tall: number) => {
      height.current = tall
    },
    opened: () => {
      const stuck = !!frame?.upTo(start.current)
      hold(stuck ? height.current - TABS_ROOM - room : 0)
    },
  }
}

export function TitleScroll({
  room,
  television,
  head,
  tabs,
  tab,
  choose,
  children,
}: {
  /** What the page keeps around it (`pageRoom`). */
  room: ViewStyle & { paddingHorizontal: number; paddingBottom: number }
  television: boolean
  head: ReactNode
  /** The parts the title has; one alone needs no tab. */
  tabs: readonly TitleTab[]
  tab: TitleTab
  choose: (tab: TitleTab) => void
  /** Its `TitlePart`s. */
  children: ReactNode
}) {
  const frame = use(PageFrameContext)
  const stuck = useStuckTabs(room.paddingBottom)
  const many = tabs.length > 1
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      ref={frame?.attach}
      onScroll={frame?.scrolled}
      scrollEventThrottle={16}
      fadingEdgeLength={focusRoom}
      className="bg-canvas"
      contentContainerStyle={{ ...room, flexGrow: 1, gap: GAP }}
      stickyHeaderIndices={many && !television ? [1] : undefined}
      onLayout={(event) => stuck.view(event.nativeEvent.layout.height)}
    >
      <View
        key="head"
        className="gap-4"
        onLayout={({ nativeEvent: { layout } }) =>
          stuck.head(layout.y + layout.height)
        }
      >
        {head}
      </View>
      {many && (
        <View
          key="tabs"
          className="border-b border-line bg-canvas"
          style={{
            marginHorizontal: -room.paddingHorizontal,
            paddingHorizontal: room.paddingHorizontal,
          }}
        >
          <Tabs
            value={tab}
            onValueChange={(next) => {
              choose(next as TitleTab)
              if (!television) stuck.opened()
            }}
          >
            {/* Right on the last tab stays there: the nearest thing that way
                is the trailer's button, over them. */}
            <TVFocusGuideView autoFocus trapFocusRight>
              <TabsList className="flex-nowrap gap-2">
                {tabs.map((name) => (
                  <TabsTrigger key={name} value={name} line>
                    <Text>{TITLE_TABS[name]}</Text>
                  </TabsTrigger>
                ))}
              </TabsList>
            </TVFocusGuideView>
          </Tabs>
        </View>
      )}
      <View key="part" style={{ minHeight: stuck.held }}>
        <Open value={tab}>{children}</Open>
      </View>
    </ScrollView>
  )
}
