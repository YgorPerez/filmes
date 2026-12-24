// "Ver todos" of the Estatísticas on the phone and the TV (#3195), as the site's `stats-all-titles.tsx`: the whole list
// behind a value, as posters with the day under each, and the whole of a list of people, genres or progress, whose rows
// open the posters of one. Each is a page over the page, and Back goes one down.
import { useCallback, useMemo } from 'react'
import { View } from 'react-native'
import { BlockList } from './block-list'
import { blocksOf, type Block } from './blocks'
import { linkFilters } from './explore-link'
import { galleryHref } from './filter-query'
import { Chevron } from './mark-glyph'
import { BackLink, PageTitle } from './page-parts'
import { NotRead, Small, titlePiece, TitlePoster } from './stats-behind'
import { galleryOf } from './stats-gallery'
import {
  entryRow,
  longestBar,
  progressRing,
  STATS_LISTS,
  type StatsOrder,
} from './stats-lists'
import { posterKey, STATS_PAGE } from './stats-page'
import type { StatsWhole } from './stats-parts'
import { useList, usePick, useStatsPlace, useVisit } from './stats-place'
import type { StatsFace, StatsPoster } from './stats-reads'
import { Chips, EntryRow, RingRow } from './stats-rows'
import type { ListState, PagedList, WholeList } from './stats-visit'
import { Button } from './ui/button'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'
import { useViewport } from './viewport-root'

/** The list she opened last, and the way back to where she opened it. */
export function Whole({ whole, from }: { whole: WholeList; from: string }) {
  const { visit, scope } = useStatsPlace()
  // The remote starts at the way back, unless she comes from one of the list.
  const landed = visit.get().left === null
  return (
    <>
      <BackLink label={from} preferred={landed} onPress={visit.leave} />
      <PageTitle>{titleOf(whole, scope)}</PageTitle>
      {whole.list === 'titles' && <Titles of={whole.of} />}
      {whole.list === 'entries' && <Entries {...whole} />}
      {whole.list === 'each' && <Each all={whole.all} />}
      {whole.list === 'sides' && <Sides entry={whole.entry} />}
    </>
  )
}

export function titleOf(
  whole: WholeList,
  scope: Parameters<typeof progressRing>[1],
) {
  if (whole.list === 'titles') return whole.caption
  if (whole.list !== 'sides') return whole.title
  return progressRing(whole.entry, scope).caption
}

/** What a list says at its end while more of it comes, or when it does not. */
function End<T>({
  list,
  state,
  words,
}: {
  list: PagedList<T>
  state: ListState<T>
  words: typeof STATS_PAGE.pages | typeof STATS_LISTS.pages
}) {
  if (state.status === 'failed')
    return <NotRead words={words} again={list.retry} />
  if (state.ended) return null
  return state.total === null ? (
    <Skeleton className="h-44 w-full" />
  ) : (
    <Small>{words.loading}</Small>
  )
}

/** The next page as its end comes near; another function after each page, so an end still near calls the next. */
function useMore<T>(list: PagedList<T>, { status, ended }: ListState<T>) {
  return useCallback(() => {
    if (status === 'ready' && !ended) void list.more()
  }, [list, status, ended])
}

/** Where in the blocks the piece she left by is. */
function useLandingBlock<T>(
  blocks: readonly Block<T>[],
  nameOf: (item: T) => string,
) {
  const { visit } = useStatsPlace()
  const { left } = useVisit(visit)
  return left === null
    ? -1
    : blocks.findIndex(({ items }) => items.some((one) => nameOf(one) === left))
}

/** The lines of posters in a block. */
const LINES = 3

function Titles({ of }: { of: string }) {
  const { visit, tv } = useStatsPlace()
  const { width } = useViewport()
  const list = visit.titles(of)
  const state = useList(list)
  const more = useMore(list, state)
  const columns = tv || width >= 600 ? 5 : 3
  const blocks = useMemo(
    () => blocksOf(state.items, columns * LINES),
    [state.items, columns],
  )
  const [first] = state.items
  const line =
    (Math.min(width, 680) / columns) * 1.5 +
    32 +
    28 * (first?.said?.length ?? 0)
  const roomOf = useCallback(
    ({ items }: Block<StatsPoster>) => Math.ceil(items.length / columns) * line,
    [columns, line],
  )
  const draw = useCallback(
    ({ items }: Block<StatsPoster>) => (
      <View className="-mx-1.5 flex-row flex-wrap gap-y-2 pb-2">
        {items.map((title) => (
          <View
            key={posterKey(title)}
            className={columns === 5 ? 'w-1/5' : 'w-1/3'}
          >
            <TitlePoster of={of} title={title} day />
          </View>
        ))}
      </View>
    ),
    [columns, of],
  )
  const landing = useLandingBlock(blocks, (title) => titlePiece(of, title))
  return (
    <>
      <InGallery of={of} />
      <BlockList
        key={columns}
        blocks={blocks}
        roomOf={roomOf}
        draw={draw}
        reachEnd={more}
        landing={landing}
      />
      <End list={list} state={state} words={STATS_PAGE.pages} />
    </>
  )
}

/** The same titles in Explorar, where it has a filter for them. */
function InGallery({ of }: { of: string }) {
  const { scope, explore } = useStatsPlace()
  const search = galleryOf(of, scope)
  const filters = search && linkFilters(galleryHref(search).split('?')[1] ?? '')
  if (!filters || !explore) return null
  return (
    <Button
      variant="quiet"
      focusable
      onPress={() => explore(filters)}
      className="flex-row items-center gap-1"
    >
      <Text className="text-brand-ink">{STATS_LISTS.gallery}</Text>
      <Chevron to="right" className="border-brand-ink" />
    </Button>
  )
}

/** The rows in a block. */
const ROWS = 12
const ROW = 78

const roomOfRows = ({ items }: Block<StatsFace>) => items.length * ROW

function Entries({ of, order }: { of: string; order: StatsOrder }) {
  const { visit, scope } = useStatsPlace()
  const list = visit.entries(of, order)
  const state = useList(list)
  const more = useMore(list, state)
  const { items } = state
  const blocks = useMemo(() => blocksOf(items, ROWS), [items])
  const top = longestBar(items, order)
  const draw = useCallback(
    (block: Block<StatsFace>) => (
      <View className="gap-2 pb-2">
        {block.items.map((entry) =>
          entry.progress === null ? (
            <EntryRow
              key={entry.key}
              of={of}
              entry={entry}
              order={order}
              top={top}
              onPress={(name) =>
                visit.enter(
                  {
                    list: 'titles',
                    of: entry.key,
                    caption: entryRow(entry, scope).caption,
                  },
                  name,
                )
              }
            />
          ) : (
            <RingRow
              key={entry.key}
              entry={entry}
              onPress={(name) => visit.enter({ list: 'sides', entry }, name)}
            />
          ),
        )}
      </View>
    ),
    [of, order, scope, top, visit],
  )
  const landing = useLandingBlock(blocks, ({ key }) => `row/${key}`)
  return (
    <>
      {state.ended && items.length === 0 && (
        <Text className="text-fg-2">
          {STATS_LISTS.fewRated(visit.get().page?.opening.values)}
        </Text>
      )}
      <BlockList
        blocks={blocks}
        roomOf={roomOfRows}
        draw={draw}
        reachEnd={more}
        landing={landing}
      />
      <End list={list} state={state} words={STATS_LISTS.pages} />
    </>
  )
}

/** The whole list of each of several, one Pessoa at a time. */
function Each({ all }: { all: readonly StatsWhole[] }) {
  const [picked, pick] = usePick(`each/${all[0]?.of}`)
  const whose = all.find(({ person }) => person.key === picked) ?? all[0]
  if (!whose) return null
  return (
    <>
      <Chips
        label={STATS_LISTS.whose}
        options={all.map(({ person }) => ({
          id: person.key,
          label: person.name,
        }))}
        value={whose.person.key}
        choose={pick}
      />
      <Entries key={whose.of} of={whose.of} order="watched" />
    </>
  )
}

/** What is left of a list and what she saw of it, one at a time. */
function Sides({ entry }: { entry: StatsFace }) {
  const { scope } = useStatsPlace()
  const { sides } = progressRing(entry, scope)
  const [picked, pick] = usePick(`side/${entry.key}`)
  const side = sides.find((one) => one.side === picked) ?? sides[0]
  if (!side) return null
  return (
    <>
      <Chips
        label={STATS_LISTS.sides}
        options={sides.map((one) => ({ id: one.side, label: one.label }))}
        value={side.side}
        choose={pick}
      />
      <Titles key={side.key} of={side.key} />
    </>
  )
}
