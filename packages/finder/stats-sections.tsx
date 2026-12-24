// The sections of the Estatísticas on the phone and the TV (#3195, spec #3166, D26), in the site's order and words: what
// is on the page comes from `stats-page.ts`, which the site reads too, and this file only draws it. One gesture
// everywhere: choosing a number, a bar, a person or a ring shows the posters behind it right there, and "Ver todos" opens
// the whole list.
import type { ReactNode } from 'react'
import { Image, Pressable, View } from 'react-native'
import { cn } from './cn'
import { SectionTitle } from './page-parts'
import { Behind, Small } from './stats-behind'
import { TapChart } from './stats-charts'
import { Most, Progress, Rankings } from './stats-most'
import {
  STATS_PAGE,
  STATS_ROW,
  statsPage,
  type StatsChart,
  type StatsCount,
  type StatsPage,
  type StatsValues,
} from './stats-page'
import { useList, usePick, useStatsPlace, useWayBack } from './stats-place'
import { Chips } from './stats-rows'
import { theme } from './theme'
import { Text } from './ui/text'
import { useLanding } from './use-landing'

/** Every section of the page, in its order. */
export function StatsSections({ values }: { values: StatsValues }) {
  const { scope } = useStatsPlace()
  const page = statsPage(values, scope)
  return (
    <View className="gap-section">
      <View className="gap-2">
        <Time time={page.time} />
        <Counts part="counts" label={STATS_PAGE.counts} counts={page.counts} />
      </View>
      {page.calendar && (
        <Chart part="calendar" chart={page.calendar}>
          <Counts
            wide
            part="facts"
            label={STATS_PAGE.facts}
            counts={page.facts}
          />
        </Chart>
      )}
      {page.ratings && <Chart part="ratings" chart={page.ratings} />}
      <Rankings page={page} />
      {page.crowd && (
        <Chart part="crowd" chart={page.crowd}>
          <Counts
            wide
            part="sides"
            label={page.crowd.title}
            counts={page.sides}
          />
        </Chart>
      )}
      <Most most={page.most} />
      <Progress />
    </View>
  )
}

const { raised, fg } = theme.color
/** The dark at the foot of the posters, under the words. */
const SHADE = `linear-gradient(to top, ${raised} 15%, ${raised}cc 45%, ${raised}1a 100%)`

/** The time in front of the screen, over the posters she liked most; opens everything she saw. The dark room's in the
 * light theme too, as every picture's words. */
function Time({ time }: { time: StatsPage['time'] }) {
  const { visit, tv } = useStatsPlace()
  const { items } = useList(visit.titles('total'))
  const name = 'all/total'
  const { hasTVPreferredFocus, onFocus } = useWayBack(name)
  const [node, land] = useLanding(hasTVPreferredFocus)
  const wall = items
    .flatMap(({ id, poster }) => (poster ? [{ id, poster }] : []))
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
        onPress={() =>
          visit.enter(
            { list: 'titles', of: 'total', caption: STATS_PAGE.everything },
            name,
          )
        }
        className="m-[-3px] rounded-md border-[3px] border-transparent focus:border-fg active:opacity-82"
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
            className="absolute inset-0"
            style={{ backgroundImage: SHADE }}
          />
          <Text variant="display" role="none" style={{ color: fg }}>
            {time.value}
          </Text>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="shrink text-body-l" style={{ color: fg }}>
              {time.label}
            </Text>
            <Text variant="control" style={{ color: fg }}>
              {STATS_PAGE.all} ›
            </Text>
          </View>
        </View>
      </Pressable>
      {time.note !== null && <Small>{time.note}</Small>}
    </View>
  )
}

/** Numbers as tiles, and what is behind the chosen one under them; the same one again closes it. */
function Counts({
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
            className={cn('p-1', wide ? (tv ? 'w-1/4' : 'w-1/2') : 'grow')}
          >
            <CountTile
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

function CountTile({
  count,
  wide,
  on,
  toggle,
}: {
  count: StatsCount
  wide: boolean
  on: boolean
  toggle: () => void
}) {
  return (
    <Pressable
      focusable
      accessibilityRole="button"
      accessibilityLabel={count.caption}
      accessibilityState={{ expanded: on }}
      onPress={toggle}
      className="m-[-3px] grow rounded-md border-[3px] border-transparent focus:border-fg active:opacity-82"
    >
      <View
        className={cn(
          'min-h-14 grow justify-center rounded-[9px] border-2 py-2',
          wide
            ? 'flex-row flex-wrap items-center justify-start gap-x-2 px-3'
            : 'items-center px-1.5',
          on ? 'border-brand bg-brand-tint' : 'border-line bg-raised',
        )}
      >
        <Text className="text-title-m">{count.value}</Text>
        <Small className={cn('shrink', on && 'font-strong text-fg')}>
          {count.label}
          {on ? ' ⌃' : ''}
        </Small>
      </View>
    </Pressable>
  )
}

/** A chart, its ways to look at it, and what is behind the chosen part. */
function Chart({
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
      <View className="gap-1">
        <SectionTitle>{chart.title}</SectionTitle>
        {chart.lead !== null && <Small>{chart.lead}</Small>}
      </View>
      <Chips
        label={STATS_PAGE.views}
        options={chart.views}
        value={view.id}
        choose={show}
      />
      <TapChart key={view.id} view={view} chosen={chosen} choose={pick} />
      {bar && (
        <Behind
          of={bar.key}
          caption={bar.caption}
          detail={bar.detail}
          wait={tv}
        />
      )}
      {children}
    </View>
  )
}
