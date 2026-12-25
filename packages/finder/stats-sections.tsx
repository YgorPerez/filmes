// The sections of the Estatísticas on the phone and the TV (#3195, spec #3166, D26), in the site's order and words: what
// is on the page comes from `stats-page.ts`, which the site reads too, and this file only draws it. One gesture
// everywhere: choosing a number, a bar, a person or a ring shows the posters behind it right there, and "Ver todos" opens
// the whole list.
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Image } from './image'
import { cn } from './cn'
import { Chevron } from './mark-glyph'
import { SectionTitle } from './page-parts'
import { PersonMark } from './person-mark'
import { Behind, Small } from './stats-behind'
import { TapChart } from './stats-charts'
import { Most, Progress, Rankings } from './stats-most'
import {
  behindBar,
  nameOfBar,
  posterKey,
  STATS_PAGE,
  STATS_ROW,
  statsPage,
  statsSections,
  type StatsBar,
  type StatsChart,
  type StatsCount,
  type StatsPage,
  type StatsSection,
  type StatsValues,
  type StatsView,
} from './stats-page'
import { useList, usePick, useStatsPlace, useWayBack } from './stats-place'
import { Chips } from './stats-rows'
import { TrendLine } from './stats-trend-line'
import { theme } from './theme'
import { Text } from './ui/text'
import { useLanding } from './use-landing'
import { RING } from './focus-ring'

/** The page under its choices. */
export function StatsSections({ values }: { values: StatsValues }) {
  const { scope } = useStatsPlace()
  const page = statsPage(values, scope)
  return (
    <View className="gap-section">
      <Numbers page={page} />
      {statsSections(page).map((section) => (
        <Section key={section.id} section={section} page={page} />
      ))}
    </View>
  )
}

/** The time in front of the screen, and the counts under it. */
export function Numbers({ page }: { page: StatsPage }) {
  return (
    <View className="gap-2">
      <Time time={page.time} />
      <Counts part="counts" label={STATS_PAGE.counts} counts={page.counts} />
    </View>
  )
}

/** One of the sections `statsSections` lists. */
export function Section({
  section,
  page,
}: {
  section: StatsSection
  page: StatsPage
}) {
  switch (section.section) {
    case 'chart':
      return (
        <Chart part={section.id} chart={section.chart}>
          <Counts
            wide
            part={`${section.id}/counts`}
            label={section.label}
            counts={section.counts}
          />
        </Chart>
      )
    case 'trend':
      return (
        <View className="gap-3">
          <SectionHead head={section.trend} />
          <TrendLine id={section.id} trend={section.trend} />
        </View>
      )
    case 'rankings':
      return <Rankings page={page} />
    case 'most':
      return <Most most={page.most} />
    case 'progress':
      return <Progress />
  }
}

const { raised, fg } = theme.color
/** The dark at the foot of the posters, under the words: whole up to `FOOT`, then thinner. As one gradient its three
 * spans took a shader that kills the phone's emulator (#3202), and two spans take a simpler one. */
const FOOT = '15%'
const SHADE = `linear-gradient(to top, ${raised} 0%, ${raised}cc 35.3%, ${raised}1a 100%)`

/** The time in front of the screen, over the posters she liked most; opens everything she saw. The dark room's in the
 * light theme too, as every picture's words. */
export function Time({
  time,
  of = 'total',
  caption = STATS_PAGE.everything,
}: {
  time: StatsPage['time']
  /** What it opens, and its name. */
  of?: string
  caption?: string
}) {
  const { visit, tv } = useStatsPlace()
  const { items } = useList(visit.titles(of))
  const name = `all/${of}`
  const { hasTVPreferredFocus, onFocus } = useWayBack(name)
  const [node, land] = useLanding(hasTVPreferredFocus)
  const wall = items
    .flatMap((title) =>
      title.poster ? [{ id: posterKey(title), poster: title.poster }] : [],
    )
    .slice(0, tv ? STATS_ROW : 6)
  return (
    <View className="gap-1">
      <Pressable
        ref={node}
        focusable
        accessibilityRole="button"
        accessibilityLabel={`${time.value} ${time.label}. ${STATS_PAGE.all}`}
        onFocus={() => {
          land()
          onFocus()
        }}
        onPress={() => visit.enter({ list: 'titles', of, caption }, name)}
        className={`m-[-3px] rounded-md active:opacity-82 ${RING}`}
      >
        <View
          className="min-h-44 justify-end overflow-hidden rounded-[9px] p-4"
          style={{ backgroundColor: raised }}
        >
          <View className="absolute inset-0 flex-row">
            {wall.map(({ id, poster }) => (
              <Image
                key={id}
                accessible={false}
                source={{ uri: poster }}
                className="h-full flex-1"
              />
            ))}
          </View>
          <View
            className="absolute inset-x-0 top-0"
            style={{ bottom: FOOT, backgroundImage: SHADE }}
          />
          <View
            className="absolute inset-x-0 bottom-0"
            style={{ height: FOOT, backgroundColor: raised }}
          />
          <Text variant="display" role="none" style={{ color: fg }}>
            {time.value}
          </Text>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="shrink text-body-l" style={{ color: fg }}>
              {time.label}
            </Text>
            <View className="flex-row items-center gap-1">
              <Text variant="control" style={{ color: fg }}>
                {STATS_PAGE.all}
              </Text>
              {/* On the dark of the posters in the light theme too. */}
              <Chevron to="right" color={fg} />
            </View>
          </View>
        </View>
      </Pressable>
      {time.note !== null && <Small>{time.note}</Small>}
    </View>
  )
}

/** Numbers as tiles, and what is behind the chosen one under them; the same one again closes it. */
export function Counts({
  part,
  label,
  counts,
  wide = false,
}: {
  part: string
  label: string
  counts: readonly StatsCount[]
  /** Two to a line on a phone, for the longer words. */
  wide?: boolean
}) {
  const { tv } = useStatsPlace()
  const [chosen, choose] = usePick(part)
  const open = counts.find(({ key }) => key === chosen)
  if (counts.length === 0) return null
  return (
    <View className="gap-2">
      <View
        role="group"
        accessibilityLabel={label}
        className="-mx-1 flex-row flex-wrap"
      >
        {counts.map((count) => (
          <View
            key={count.key}
            className={cn(
              'p-1',
              wide ? (tv ? 'w-1/4' : 'w-1/2') : 'min-w-20 grow basis-0',
            )}
          >
            <Tile
              count={count}
              wide={wide}
              on={count === open}
              toggle={() => choose(count === open ? '' : count.key)}
            />
          </View>
        ))}
      </View>
      {open && (
        <Behind of={open.key} caption={open.caption} detail={open.detail} />
      )}
    </View>
  )
}

type TileProps = {
  count: StatsCount
  wide: boolean
  on: boolean
}

/** A number, and what it opens; one that opens nothing is only read. */
function Tile({ toggle, ...tile }: TileProps & { toggle: () => void }) {
  if (tile.count.still)
    return (
      <View accessible accessibilityLabel={tile.count.caption} className="grow">
        <TileWords {...tile} />
      </View>
    )
  return <CountTile {...tile} toggle={toggle} />
}

function CountTile({
  count,
  wide,
  on,
  toggle,
}: TileProps & { toggle: () => void }) {
  return (
    <Pressable
      focusable
      accessibilityRole="button"
      accessibilityLabel={count.caption}
      accessibilityState={{ expanded: on }}
      onPress={toggle}
      className={`m-[-3px] grow rounded-md active:opacity-82 ${RING}`}
    >
      <TileWords count={count} wide={wide} on={on} />
    </Pressable>
  )
}

/** The number and its name, in the middle of a tile as tall as the tallest
 * of its line. */
function TileWords({ count, wide, on }: TileProps) {
  return (
    <View
      className={cn(
        'min-h-14 grow items-center rounded-[9px] border-2 py-2',
        wide ? 'flex-row gap-x-2 px-3' : 'justify-center px-1.5',
        on ? 'border-brand bg-brand-tint' : 'border-line bg-raised',
      )}
    >
      <Text className="text-title-m">{count.value}</Text>
      <View className="shrink flex-row items-center gap-1">
        <Small
          className={cn(
            'shrink',
            !wide && 'text-center',
            on && 'font-strong text-fg',
          )}
        >
          {count.label}
        </Small>
        {on && <Chevron to="up" className="border-fg" />}
      </View>
    </View>
  )
}

/** Whose bars they are and what each has in the chosen one; a screen reader
 * has it in the bar's name. */
function Said({
  people,
  bar,
}: {
  people: NonNullable<StatsView['people']>
  bar: StatsBar
}) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      className="flex-row flex-wrap items-center gap-x-4 gap-y-1.5"
    >
      <Text className="font-strong">{nameOfBar(bar)}</Text>
      {people.map((person, i) => (
        <View key={person.key} className="flex-row items-center gap-1.5">
          <PersonMark person={person} />
          <Text>{person.name}</Text>
          <Text className="font-strong">{bar.parts?.[i]?.said}</Text>
        </View>
      ))}
    </View>
  )
}

function SectionHead({ head }: { head: Pick<StatsChart, 'title' | 'lead'> }) {
  return (
    <View className="gap-1">
      <SectionTitle>{head.title}</SectionTitle>
      {head.lead !== null && <Small>{head.lead}</Small>}
    </View>
  )
}

/** A chart, its ways to look at it, and what is behind the chosen part. */
export function Chart({
  part,
  chart,
  children,
}: {
  part: string
  chart: StatsChart
  children?: ReactNode
}) {
  const { tv } = useStatsPlace()
  const [shown, show] = usePick(part)
  const view = chart.views.find((one) => one.id === shown) ?? chart.views[0]
  const [picked, pick] = usePick(`${part}/${view.id}`)
  const chosen = picked ?? view.chosen
  const bar = view.bars.find(({ key }) => key === chosen)
  return (
    <View className="gap-3">
      <SectionHead head={chart} />
      <Chips
        label={STATS_PAGE.views}
        options={chart.views}
        value={view.id}
        choose={show}
      />
      <TapChart key={view.id} view={view} chosen={chosen} choose={pick} />
      {bar && view.people && <Said people={view.people} bar={bar} />}
      {bar &&
        behindBar(bar).map(({ of, caption }) => (
          <Behind
            key={of}
            of={of}
            caption={caption}
            detail={bar.detail}
            wait={tv}
          />
        ))}
      {children}
    </View>
  )
}
