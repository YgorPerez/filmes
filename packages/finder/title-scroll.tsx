// How a title's page scrolls (#2975, map #2937 D25): what is over the tabs, the
// tabs, and the part one of them opens, all of them rows of data
// (`title-rows.ts`, #3471). On the phone the tabs stay at the top.
// On the TV they scroll with the page: the remote gets back to them row by
// row, and Android brings the row it reaches to the page's own top, which a
// bar would cover.
import { use, useRef, useState, type ReactNode } from 'react'
import {
  ScrollView,
  TVFocusGuideView,
  View,
  type ViewStyle,
} from 'react-native'
import { TITLE_TABS, type TitleTab } from './title-page'
import { tabOf, titleRows, type SeasonRow, type TitleRow } from './title-rows'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Text } from './ui/text'
import { focusRoom, PageFrameContext } from './use-landing'

/** The room under the stuck tabs, for what the page scrolls to. */
export const TABS_ROOM = 56

/** The room over a row, which it carries itself: a list puts none between
 * its rows. The first of a tab stands clear of the tabs. */
function roomOver(row: TitleRow, first: boolean) {
  if (first) return 'pt-4'
  switch (row.kind) {
    case 'earlier':
      return 'pt-group'
    case 'episode':
      return row.first ? 'pt-group' : 'pt-section'
    default:
      return 'pt-4'
  }
}

/** How the tabs, once stuck, open a part right under them: the page goes back
 * up to the part's start, and a page with a short one is tall enough to stand
 * there, or it would jump to its own top. */
function useStuckTabs() {
  const frame = use(PageFrameContext)
  const start = useRef(0)
  const height = useRef(0)
  const [held, hold] = useState(0)
  return {
    /** The least the page's height is. */
    held,
    head: (bottom: number) => {
      start.current = bottom
    },
    view: (tall: number) => {
      height.current = tall
    },
    opened: () => {
      const stuck = !!frame?.upTo(start.current)
      // The pixel is what a layout rounds.
      hold(stuck ? Math.ceil(start.current + height.current) + 1 : 0)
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
  episodes,
  draw,
  over,
}: {
  /** What the page keeps around it (`pageRoom`). */
  room: ViewStyle & { paddingHorizontal: number; paddingBottom: number }
  television: boolean
  head: ReactNode
  /** The parts the title has; one alone needs no tab. */
  tabs: readonly TitleTab[]
  tab: TitleTab
  choose: (tab: TitleTab) => void
  /** The rows of Episódios. */
  episodes: readonly SeasonRow[]
  /** A row under the tabs. */
  draw: (row: TitleRow) => ReactNode
  /** What opens over the page, whichever rows are drawn. */
  over?: ReactNode
}) {
  const frame = use(PageFrameContext)
  const stuck = useStuckTabs()
  const rows = titleRows(tabs, episodes)
  const many = tabs.length > 1
  return (
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        ref={frame?.attach}
        onScroll={frame?.scrolled}
        scrollEventThrottle={16}
        fadingEdgeLength={focusRoom}
        className="bg-canvas"
        contentContainerStyle={{ ...room, flexGrow: 1, minHeight: stuck.held }}
        stickyHeaderIndices={many && !television ? [1] : undefined}
        onLayout={(event) => stuck.view(event.nativeEvent.layout.height)}
      >
        {rows.map((row, at) => {
          if (row.kind === 'head')
            return (
              <View
                key={row.key}
                className="gap-4 pb-4"
                onLayout={({ nativeEvent: { layout } }) =>
                  stuck.head(layout.y + layout.height)
                }
              >
                {head}
              </View>
            )
          if (row.kind === 'tabs')
            return (
              <View
                key={row.key}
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
                  {/* Right on the last tab stays there: the nearest thing
                      that way is the trailer's button, over them. */}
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
            )
          // The rows of a tab stay while another is open, as she left them,
          // and nothing in them takes the remote.
          const first = tabOf(rows[at - 1]!) !== tabOf(row)
          return (
            <View
              key={row.key}
              className={
                tabOf(row) !== tab
                  ? 'hidden'
                  : many
                    ? roomOver(row, first)
                    : undefined
              }
            >
              {draw(row)}
            </View>
          )
        })}
      </ScrollView>
      {over}
    </>
  )
}
