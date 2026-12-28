// How a title's page scrolls (#2975, map #2937 D25): what is over the tabs, the
// tabs, and the part one of them opens, all of them rows of data
// (`title-rows.ts`, #3471). A list draws the rows near what she sees, on the
// phone (#3472) and the TV (#3473). On the phone the tabs stay at the top. On
// the TV they scroll with the page: the remote gets back to them row by row,
// and Android brings the row it reaches to the page's own top, which a bar
// would cover.
import { use, type ComponentType, type ReactNode } from 'react'
import { TVFocusGuideView, View, type ViewStyle } from 'react-native'
import type { EpisodesPart } from './season-part'
import type { TitleListProps } from './title-list'
import { TITLE_TABS, type TitleTab } from './title-page'
import { listParts, tabOf, titleRows, type TitleRow } from './title-rows'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'
import { BAR_ROOM, useListPlace } from './use-list-place'
import { titleList } from './use-title-list'
import { useViewport } from './viewport-root'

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

/** `pt-4`, over the row right under the tabs or the progress. */
const UNDER_TABS = 16

/** A page less tall than this keeps only its tabs in sight, as on the site: a
 * phone on its side. */
const TALL = 600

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
  long?: EpisodesPart['long']
  landing?: EpisodesPart['landing']
  /** A row under the tabs. */
  draw: (row: TitleRow) => ReactNode
  /** What opens over the page, whichever rows are drawn. */
  over?: ReactNode
}

export function TitleScroll(props: PageProps) {
  return <ListPage {...props} List={titleList(props.television)} />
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
  long: part,
  landing,
  draw,
  over,
}: PageProps & { List: ComponentType<TitleListProps> }) {
  const frame = use(PageFrameContext)
  const many = tabs.length > 1
  const { held, listed } = listParts(titleRows(tabs, episodes), tab)
  const { height } = useViewport()
  const long = tab === 'episodes' ? part : undefined
  const place = useListPlace({
    frame,
    television,
    side: paddingHorizontal,
    many,
    tab,
    choose,
    listed,
    going,
    reading: long?.reading,
    stays: many && !!long && !television && height >= TALL,
  })
  const { list, stuck, below, least } = place
  const row = <TabsRow tabs={tabs} tab={tab} choose={place.change} />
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
                    place.onTabs(paddingTop + layout.y, layout.height)
                  }
                >
                  {row}
                </View>
              )}
              {held.map((row, index) => (
                <View
                  key={row.key}
                  // As the tabs, once the buttons over the page say it.
                  aria-hidden={(below && row.kind === 'season') || undefined}
                  onLayout={
                    row.kind === 'season'
                      ? ({ nativeEvent: { layout } }) => {
                          // It has no place while another tab is open.
                          if (layout.height > 0)
                            place.onButtons(paddingTop + layout.y + UNDER_TABS)
                        }
                      : undefined
                  }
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
          onView={place.onView}
          remote={television ? { landing } : undefined}
        />
        {many && stuck && (
          <View
            className="absolute inset-x-0 top-0 border-b border-line bg-canvas"
            style={{ paddingHorizontal }}
          >
            {row}
            {below && (
              <View style={{ paddingVertical: BAR_ROOM }}>{long?.bar}</View>
            )}
          </View>
        )}
      </View>
      {over}
    </>
  )
}
