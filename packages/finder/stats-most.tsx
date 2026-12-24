// The lists of the Estatísticas on the phone and the TV (#3195), as the site's `stats-lists.tsx`: who appears most, with
// a photo, and what does, under one switch of their order; what she saw most; and her progress, a grid of rings.
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { cn } from './cn'
import type { ViewNode } from './native-refs'
import { SectionTitle } from './page-parts'
import { Behind, NotRead, SeeAll, WaitingBehind } from './stats-behind'
import { ChosenFirst, TapChart, useChoosing } from './stats-charts'
import {
  entryRow,
  longestBar,
  PROGRESS_KINDS,
  progressRing,
  STATS_LISTS,
  STATS_ORDERS,
  type StatsOrder,
  type StatsRing,
  type StatsTab,
} from './stats-lists'
import type { StatsPage } from './stats-page'
import { useList, usePick, useStatsPlace } from './stats-place'
import type { StatsFace } from './stats-reads'
import { Chips, EntryRow, Ring, RingWords } from './stats-rows'
import type { PagedList } from './stats-visit'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'
import { RING } from './focus-ring'

/** How many rows a list shows before "Ver todos". */
const ROWS = 5
/** How many rings stand on the page before "Ver todos". */
const RINGS = 8

/** A list on the way, as tall as it comes: the first of it is open. */
function WaitingRows() {
  return (
    <View accessibilityState={{ busy: true }} className="gap-2">
      <Skeleton className="h-14 w-full" />
      <WaitingBehind />
      {Array.from({ length: ROWS - 1 }, (_, n) => (
        <Skeleton key={n} className="h-14 w-full" />
      ))}
    </View>
  )
}

/** The rings on the way, and the posters behind the first. */
function WaitingRings() {
  const { tv } = useStatsPlace()
  return (
    <View accessibilityState={{ busy: true }} className="gap-2">
      <View className="-mx-1 flex-row flex-wrap">
        {Array.from({ length: RINGS }, (_, n) => (
          <View key={n} className={cn('p-1', tv ? 'w-1/4' : 'w-1/2')}>
            <Skeleton className="h-20 w-full" />
          </View>
        ))}
      </View>
      <WaitingBehind />
      <WaitingBehind />
    </View>
  )
}

/** A section's title, and the whole list of what it shows. */
function SectionHead({
  title,
  list,
}: {
  title: string
  /** None where the section shows a chart. */
  list: { of: string; order: StatsOrder; title: string } | null
}) {
  const { visit } = useStatsPlace()
  return (
    <View className="min-h-12 flex-row items-center justify-between gap-3">
      <View className="flex-1">
        <SectionTitle>{title}</SectionTitle>
      </View>
      {list && (
        <SeeAll
          name={`list/${list.of}`}
          of={list.title}
          onPress={(name) => visit.enter({ list: 'entries', ...list }, name)}
        />
      )}
    </View>
  )
}

/** Who and what appears most, under the one switch of their order. */
export function Rankings({ page }: { page: StatsPage }) {
  const [picked, setOrder] = usePick('order')
  const order: StatsOrder = picked === 'rated' ? 'rated' : 'watched'
  if (page.who.length + page.what.length === 0) return null
  return (
    <View className="gap-section">
      <Chips
        label={STATS_LISTS.order}
        options={STATS_ORDERS.map((one) => ({
          id: one.order,
          label: one.label,
        }))}
        value={order}
        choose={setOrder}
      />
      <Ranking title={STATS_LISTS.who} tabs={page.who} order={order} />
      <Ranking
        title={STATS_LISTS.what}
        tabs={page.what}
        order={order}
        decades={page.decades}
      />
    </View>
  )
}

function Ranking({
  title,
  tabs,
  order,
  decades = null,
}: {
  title: string
  tabs: readonly StatsTab[]
  order: StatsOrder
  decades?: StatsPage['decades']
}) {
  const [chosen, choose] = usePick(title)
  const tab = tabs.find((one) => one.id === chosen) ?? tabs[0]
  if (tab === undefined) return null
  const chart = tab.id === 'decades' ? decades : null
  return (
    <View className="gap-3">
      <SectionHead
        title={title}
        list={chart ? null : { of: tab.id, order, title: tab.label }}
      />
      <Chips
        label={STATS_LISTS.which}
        options={tabs}
        value={tab.id}
        choose={choose}
      />
      {chart ? (
        <Decades key={order} view={chart[order]} />
      ) : (
        <Rows key={`${tab.id} ${order}`} of={tab.id} order={order} />
      )}
    </View>
  )
}

/** The words or the wait in place of a list with nothing to draw yet. */
function Unread({
  list,
  failed,
  waiting,
}: {
  list: PagedList<StatsFace>
  failed: boolean
  waiting: ReactNode
}) {
  return failed ? (
    <NotRead words={STATS_LISTS.pages} again={list.retry} />
  ) : (
    waiting
  )
}

/** The first of a list, the first of them open. */
function Rows({ of, order }: { of: string; order: StatsOrder }) {
  const { visit, scope } = useStatsPlace()
  const list = visit.entries(of, order)
  const { items, total, status } = useList(list)
  /** None while she chose none; empty once she closed what was open. */
  const [picked, pick] = usePick(`row/${of}/${order}`)
  if (total === null)
    return (
      <Unread
        list={list}
        failed={status === 'failed'}
        waiting={<WaitingRows />}
      />
    )
  if (items.length === 0)
    return (
      <Text className="text-fg-2">
        {STATS_LISTS.fewRated(visit.get().page?.opening.values)}
      </Text>
    )
  const open = picked ?? items[0]?.key
  const top = longestBar(items, order)
  return (
    <View className="gap-2">
      {items.slice(0, ROWS).map((entry) => (
        <View key={entry.key} className="gap-1">
          <EntryRow
            of={of}
            entry={entry}
            order={order}
            top={top}
            open={entry.key === open}
            onPress={() => pick(entry.key === open ? '' : entry.key)}
          />
          {entry.key === open && (
            <Behind
              of={entry.key}
              caption={entryRow(entry, scope).caption}
              shown={STATS_LISTS.best}
            />
          )}
        </View>
      ))}
    </View>
  )
}

function Decades({
  view,
}: {
  view: NonNullable<StatsPage['decades']>['rated']
}) {
  const { tv, visit } = useStatsPlace()
  const [picked, pick] = usePick(view?.id ?? 'rated-decades')
  if (view === null)
    return (
      <Text className="text-fg-2">
        {STATS_LISTS.fewRated(visit.get().page?.opening.values)}
      </Text>
    )
  const chosen = picked ?? view.chosen
  const bar = view.bars.find(({ key }) => key === chosen)
  return (
    <View className="gap-2">
      <TapChart view={view} chosen={chosen} choose={pick} />
      {bar && (
        <Behind
          of={bar.key}
          caption={bar.caption}
          detail={bar.detail}
          wait={tv}
        />
      )}
    </View>
  )
}

/** The films she saw again and her Séries with the most episodes. */
export function Most({ most }: { most: StatsPage['most'] }) {
  if (most.length === 0) return null
  return (
    <View className="gap-3">
      <SectionTitle>{STATS_LISTS.most}</SectionTitle>
      {most.map(({ key, caption }) => (
        <Behind key={key} of={key} caption={caption} />
      ))}
    </View>
  )
}

/** Her progress: a ring for each list, the closest to done first. */
export function Progress() {
  const { visit } = useStatsPlace()
  const { kinds: has, total } = useList(visit.entries('progress', 'watched'))
  const [picked, pick] = usePick('progress')
  const known = total !== null
  if (known && has.length === 0) return null
  const kinds = PROGRESS_KINDS.filter(
    ({ kind }) => (kind === 'progress' && has.length > 1) || has.includes(kind),
  )
  const kind = kinds.find((one) => one.kind === picked)?.kind ?? 'progress'
  const label =
    kind === 'progress'
      ? STATS_LISTS.progress
      : (kinds.find((one) => one.kind === kind)?.label ?? STATS_LISTS.progress)
  return (
    <View className="gap-3">
      <SectionHead
        title={STATS_LISTS.progress}
        list={known ? { of: kind, order: 'watched', title: label } : null}
      />
      <Chips
        label={STATS_LISTS.progressKinds}
        options={kinds.map((one) => ({ id: one.kind, label: one.label }))}
        value={kind}
        choose={pick}
      />
      <Rings key={kind} of={kind} />
    </View>
  )
}

function Rings({ of }: { of: string }) {
  const { visit, scope, tv } = useStatsPlace()
  const list = visit.entries(of, 'watched')
  const { items, total, status } = useList(list)
  const [picked, pick] = usePick(`ring/${of}`)
  if (total === null)
    return (
      <Unread
        list={list}
        failed={status === 'failed'}
        waiting={<WaitingRings />}
      />
    )
  // The ones with nothing seen wait at the end of "Ver todos".
  const begun = items.filter((entry) => entry.titles > 0)
  const rings = (begun.length > 0 ? begun : items)
    .slice(0, RINGS)
    .map((entry) => progressRing(entry, scope))
  const chosen = rings.find((ring) => ring.key === picked) ?? rings[0]
  return (
    <View className="gap-2">
      <ChosenFirst>
        {(hold) => (
          <View className="-mx-1 flex-row flex-wrap">
            {rings.map((ring) => (
              <View
                key={ring.key}
                className={cn('p-1', tv ? 'w-1/4' : 'w-1/2')}
              >
                <RingTile
                  ring={ring}
                  on={ring === chosen}
                  hold={hold}
                  choose={() => pick(ring.key)}
                />
              </View>
            ))}
          </View>
        )}
      </ChosenFirst>
      {chosen?.sides.map((side) => (
        <Behind
          key={side.side}
          of={side.key}
          caption={side.caption}
          wait={tv}
        />
      ))}
    </View>
  )
}

function RingTile({
  ring,
  on,
  hold,
  choose,
}: {
  ring: StatsRing
  on: boolean
  hold: (node: ViewNode | null) => void
  choose: () => void
}) {
  const { tv } = useStatsPlace()
  const choosing = useChoosing(on, choose)
  return (
    <Pressable
      ref={on ? hold : undefined}
      accessibilityRole="button"
      accessibilityLabel={ring.caption}
      accessibilityState={{ selected: on }}
      focusable
      {...choosing}
      className={`grow rounded-md active:opacity-82 ${RING}`}
    >
      <View
        className={cn(
          'grow gap-2.5 rounded-[9px] p-2.5',
          tv ? '' : 'flex-row items-center',
          on
            ? 'border-2 border-brand bg-brand-tint'
            : 'border-2 border-line bg-raised',
        )}
      >
        <Ring share={ring.share}>{ring.count}</Ring>
        <RingWords ring={ring} />
      </View>
    </Pressable>
  )
}
