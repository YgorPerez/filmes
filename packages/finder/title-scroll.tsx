// How a title's page scrolls (#2975, map #2937 D25): what is over the tabs, the
// tabs, and the part one of them opens, all of them rows of data
// (`title-rows.ts`, #3471). A list draws the rows near what she sees, on the
// phone (#3472) and the TV (#3473). On the phone the tabs stay at the top. On
// the TV they scroll with the page: the remote gets back to them row by row,
// and Android brings the row it reaches to the page's own top, which a bar
// would cover.
import {
  use,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import {
  ScrollView,
  TVFocusGuideView,
  View,
  type ViewStyle,
} from 'react-native'
import type { EpisodesPart } from './season-part'
import type { TitleListProps } from './title-list'
import { TITLE_TABS, type TitleTab } from './title-page'
import { listParts, tabOf, titleRows, type TitleRow } from './title-rows'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Text } from './ui/text'
import { focusRoom, PageFrameContext } from './use-landing'
import { leastHeight, useListPlace } from './use-list-place'
import { useTitleList } from './use-title-list'
import { useViewport } from './viewport-root'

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

type PageProps = {
  /** What the page keeps around it (`pageRoom`). */
  room: ViewStyle & {
    paddingHorizontal: number
    paddingTop: number
    paddingBottom: number
  }
  television: boolean
  head: ReactNode
  /** The parts the title has; one alone needs no tab. */
  tabs: readonly TitleTab[]
  tab: TitleTab
  choose: (tab: TitleTab) => void
  /** The rows of Episódios. */
  episodes: EpisodesPart['rows']
  /** The Episódio the page goes to, and the one its remote lands on. */
  going?: EpisodesPart['going']
  landing?: EpisodesPart['landing']
  /** A row under the tabs. */
  draw: (row: TitleRow) => ReactNode
  /** What opens over the page, whichever rows are drawn. */
  over?: ReactNode
}

export function TitleScroll(props: PageProps) {
  const List = useTitleList(props.television)
  return List ? <ListPage {...props} List={List} /> : <WholePage {...props} />
}

function TabsRow({
  tabs,
  tab,
  choose,
}: Pick<PageProps, 'tabs' | 'tab' | 'choose'>) {
  return (
    <Tabs value={tab} onValueChange={(next) => choose(next as TitleTab)}>
      {/* Right on the last tab stays there: the nearest thing that way is the
          trailer's button, over them. */}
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
  )
}

/** The page on a list, which owns the scroll and draws only the rows near what
 * she sees. The library's own stuck header has open bugs on Android in both, so
 * on the phone a second bar of tabs stands over the page once the first is past
 * its top (D3). */
function ListPage({
  List,
  room: { paddingHorizontal, paddingTop, paddingBottom },
  television,
  head,
  tabs,
  tab,
  choose,
  episodes,
  going,
  landing,
  draw,
  over,
}: PageProps & { List: ComponentType<TitleListProps> }) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const many = tabs.length > 1
  const { held, listed } = listParts(titleRows(tabs, episodes), tab)
  const { list, stuck, least, onTabs, onView, change } = useListPlace({
    frame,
    television,
    many,
    tab,
    choose,
    listed,
    going,
  })
  const row = <TabsRow tabs={tabs} tab={tab} choose={change} />
  return (
    <>
      <View className="flex-1 bg-canvas">
        <List
          ref={list}
          header={
            <>
              <View className="gap-4 pb-4">{head}</View>
              {many && (
                <View
                  // The bar over the page says them then.
                  aria-hidden={stuck || undefined}
                  className="border-b border-line"
                  style={{
                    marginHorizontal: -paddingHorizontal,
                    paddingHorizontal,
                  }}
                  onLayout={({ nativeEvent: { layout } }) =>
                    onTabs(paddingTop + layout.y, layout.height)
                  }
                >
                  {row}
                </View>
              )}
              {held.map((row, index) => (
                <View
                  key={row.key}
                  className={
                    tabOf(row) !== tab
                      ? 'hidden'
                      : many
                        ? roomOver(row, index === 0)
                        : undefined
                  }
                >
                  {draw(row)}
                </View>
              ))}
            </>
          }
          rows={listed}
          draw={(row) => (
            <View
              className={
                many
                  ? roomOver(
                      row,
                      row === listed[0] && !held.some((h) => tabOf(h) === tab),
                    )
                  : undefined
              }
            >
              {draw(row)}
            </View>
          )}
          content={{
            paddingTop,
            paddingBottom,
            paddingLeft: paddingHorizontal,
            paddingRight: paddingHorizontal,
            minHeight: least,
          }}
          onScroll={frame?.scrolled}
          onView={onView}
          remote={television ? { landing, ahead: height } : undefined}
        />
        {many && stuck && (
          <View
            className="absolute inset-x-0 top-0 border-b border-line bg-canvas"
            style={{ paddingHorizontal }}
          >
            {row}
          </View>
        )}
      </View>
      {over}
    </>
  )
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
      hold(stuck ? leastHeight(start.current, height.current) : 0)
    },
  }
}

/** The page with every row drawn. */
function WholePage({
  room,
  television,
  head,
  tabs,
  tab,
  choose,
  episodes,
  draw,
  over,
}: PageProps) {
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
                <TabsRow
                  tabs={tabs}
                  tab={tab}
                  choose={(next) => {
                    choose(next)
                    if (!television) stuck.opened()
                  }}
                />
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
