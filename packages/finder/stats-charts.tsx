// The charts of the Estatísticas on the phone and the TV (#3195, spec #3166, D26), as the site's `tap-chart.tsx`: a bar,
// or a day of a month, is a button. A tap chooses it on the phone; on the TV the remote does by standing on it, so left
// and right walk the bars. The chosen one is velvet, and says so without the colour too: its number over it and its name
// in bold. Every bar says its value to a screen reader, an empty one too.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Easing,
  findNodeHandle,
  Pressable,
  ScrollView,
  TVFocusGuideView,
  View,
} from 'react-native'
import { cn } from './cn'
import type { ViewNode } from './native-refs'
import { Chevron } from './mark-glyph'
import { personFill } from './person-mark'
import { Small } from './stats-behind'
import {
  isEmptyBar,
  monthDays,
  STATS_PAGE,
  turnedMonth,
  WEEK,
  type StatsBar,
  type StatsView,
} from './stats-page'
import { usePick, useStatsPlace } from './stats-place'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** From 0 to 1 as a chart appears; at 1 from the start with reduced motion. */
export function useEntrance() {
  const [value] = useState(() => new Animated.Value(0))
  useEffect(() => {
    let live = true
    const enter = Animated.timing(value, {
      toValue: 1,
      duration: 400,
      easing: Easing.out((t) => Easing.cubic(t)),
      useNativeDriver: true,
    })
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (!live) return
        if (reduced) value.setValue(1)
        else enter.start()
      },
      () => value.setValue(1),
    )
    return () => {
      live = false
      enter.stop()
    }
  }, [value])
  return value
}

/** Coming into a group of parts, the remote lands on the chosen one: another would be chosen by the way in. */
export function ChosenFirst({
  children,
}: {
  children: (hold: (node: ViewNode | null) => void) => ReactNode
}) {
  const { tv } = useStatsPlace()
  const [chosen, setChosen] = useState<number | null>(null)
  const hold = useCallback((node: ViewNode | null) => {
    if (node) setChosen(findNodeHandle(node) ?? null)
  }, [])
  if (!tv) return children(hold)
  return (
    <TVFocusGuideView destinations={chosen === null ? [] : [chosen]}>
      {children(hold)}
    </TVFocusGuideView>
  )
}

/** What chooses a part: the tap, and on the TV the focus. */
export function useChoosing(on: boolean, choose: () => void) {
  const { tv } = useStatsPlace()
  return {
    onPress: choose,
    onFocus: () => {
      if (tv && !on) choose()
    },
  }
}

const RING = 'border-[3px] border-transparent focus:border-fg active:opacity-82'

type ChartProps = {
  view: StatsView
  chosen: string
  choose: (key: string) => void
}

export function TapChart(props: ChartProps) {
  return props.view.id === 'days' ? <Days {...props} /> : <Bars {...props} />
}

/** A bar's least width: the twelve months fit a phone, and years and decades past its width scroll. */
const SLOT = 44
const LEAST = 26
const WIDE: ReadonlySet<StatsView['id']> = new Set<StatsView['id']>([
  'years',
  'decades',
  'rated-decades',
  'sessions',
])

function Bars({ view, chosen, choose }: ChartProps) {
  const { bars } = view
  const max = view.max ?? Math.max(1, ...bars.map((bar) => bar.value))
  const slot = WIDE.has(view.id) ? SLOT : LEAST
  const grown = useEntrance()
  // More years than the width holds open where the chosen one is.
  const [start] = useState(() => ({
    x: Math.max(0, bars.findIndex(({ key }) => key === chosen) * slot - 150),
    y: 0,
  }))
  return (
    <ChosenFirst>
      {(hold) => (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentOffset={start}
          contentContainerClassName="min-w-full"
        >
          {bars.map((bar) => (
            <View
              key={bar.key}
              style={{ flexGrow: 1, flexBasis: 0, minWidth: slot }}
            >
              <Bar
                bar={bar}
                max={max}
                people={view.people}
                on={bar.key === chosen}
                grown={grown}
                hold={hold}
                choose={() => choose(bar.key)}
              />
            </View>
          ))}
        </ScrollView>
      )}
    </ChosenFirst>
  )
}

/** The tallest bar, under the number of the chosen one. */
const TALL = 124

function Bar({
  bar,
  max,
  people,
  on,
  grown,
  hold,
  choose,
}: {
  bar: StatsBar
  /** What a bar as tall as the chart is worth. */
  max: number
  people: StatsView['people']
  on: boolean
  grown: Animated.Value
  hold: (node: ViewNode | null) => void
  choose: () => void
}) {
  const choosing = useChoosing(on, choose)
  const empty = isEmptyBar(bar)
  return (
    <Pressable
      ref={on ? hold : undefined}
      accessibilityRole="button"
      accessibilityLabel={bar.caption}
      accessibilityState={{ selected: on, disabled: empty }}
      disabled={empty}
      focusable={!empty}
      {...choosing}
      className={cn('rounded-sm', RING)}
    >
      {people ? (
        <Beside bar={bar} max={max} people={people} on={on} grown={grown} />
      ) : (
        <Alone bar={bar} max={max} on={on} grown={grown} />
      )}
      <Small
        className={cn(
          '-mx-[3px] pt-1 text-center',
          on && 'font-strong text-fg',
        )}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
      >
        {bar.label}
      </Small>
    </Pressable>
  )
}

type Drawn = {
  bar: StatsBar
  max: number
  on: boolean
  grown: Animated.Value
}

const PLOT = 'h-[148px] items-center justify-end border-b border-line-strong'

/** One bar, its number over it while chosen. */
function Alone({ bar, max, on, grown }: Drawn) {
  return (
    <View className={PLOT}>
      {on && (
        // Wider than its bar: a thousand episodes in a phone's month.
        <Small
          className="-mx-4 font-strong text-fg"
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
        >
          {bar.value.toLocaleString('pt-BR')}
        </Small>
      )}
      <Animated.View
        style={{
          width: '78%',
          maxWidth: 56,
          height: bar.value === 0 ? 0 : Math.max(3, (TALL * bar.value) / max),
          transform: [{ scaleY: grown }],
          transformOrigin: 'bottom',
        }}
      >
        <View
          className={cn(
            'flex-1 rounded-t-xs',
            on ? 'bg-brand-ink' : 'bg-line-strong',
          )}
        />
      </Animated.View>
    </View>
  )
}

/** A bar for each Pessoa, in her colour; the chosen place is lit. */
function Beside({
  bar,
  max,
  people,
  on,
  grown,
}: Drawn & { people: NonNullable<StatsView['people']> }) {
  return (
    <View
      className={cn(
        'h-[148px] flex-row items-end justify-center gap-0.5 rounded-t-sm border-b border-line-strong px-1',
        on && 'bg-brand-tint',
      )}
    >
      {people.map((person, i) => {
        const value = bar.parts?.[i]?.value ?? null
        return (
          <Animated.View
            key={person.key}
            style={{
              flex: 1,
              maxWidth: 20,
              height: value === null ? 0 : Math.max(3, (TALL * value) / max),
              transform: [{ scaleY: grown }],
              transformOrigin: 'bottom',
            }}
          >
            <View className={cn('flex-1 rounded-t-xs', personFill(person))} />
          </Animated.View>
        )
      })}
    </View>
  )
}

/** The days of a year, a month at a time: what she saw as dots under the day. */
function Days({ view, chosen, choose }: ChartProps) {
  const [turned, turn] = usePick('month')
  const month = turned ?? chosen.slice(4, 11)
  const { days, before, name } = monthDays(month)
  const bars = new Map(view.bars.map((bar) => [bar.key, bar]))
  return (
    <View className="w-full max-w-md gap-1">
      <MonthHead month={month} name={name} turn={turn} />
      <View
        className="flex-row"
        importantForAccessibility="no-hide-descendants"
        aria-hidden
      >
        {WEEK.map((day, i) => (
          <Small key={i} className="w-[14.28%] text-center">
            {day}
          </Small>
        ))}
      </View>
      <ChosenFirst>
        {(hold) => (
          <View className="flex-row flex-wrap">
            {Array.from({ length: before }, (_, i) => (
              <View key={i} className="w-[14.28%]" />
            ))}
            {days.map((key, i) => (
              <View key={key} className="w-[14.28%]">
                <Day
                  number={i + 1}
                  bar={bars.get(key)}
                  on={key === chosen}
                  hold={hold}
                  choose={() => choose(key)}
                />
              </View>
            ))}
          </View>
        )}
      </ChosenFirst>
    </View>
  )
}

function MonthHead({
  month,
  name,
  turn,
}: {
  /** `YYYY-MM`. */
  month: string
  name: string
  turn: (month: string) => void
}) {
  return (
    <View className="flex-row items-center justify-between">
      <Turn
        label={STATS_PAGE.previousMonth}
        to={turnedMonth(month, -1)}
        turn={turn}
        way="left"
      />
      <Text
        variant="h3"
        accessibilityLiveRegion="polite"
        className="capitalize"
      >
        {name}
      </Text>
      <Turn
        label={STATS_PAGE.nextMonth}
        to={turnedMonth(month, 1)}
        turn={turn}
        way="right"
      />
    </View>
  )
}

/** Past an end of the year it stays, dimmed: a button that leaves takes the remote's place with it. */
function Turn({
  label,
  to,
  turn,
  way,
}: {
  label: string
  to: string | null
  turn: (month: string) => void
  way: 'left' | 'right'
}) {
  return (
    <Button
      variant="quiet"
      focusable
      accessibilityLabel={label}
      accessibilityState={{ disabled: to === null }}
      onPress={() => {
        if (to !== null) turn(to)
      }}
      className="items-center"
    >
      <Chevron
        to={way}
        className={to === null ? 'border-line-strong' : 'border-fg'}
      />
    </Button>
  )
}

const MOST_DOTS = 3

/** A day; one with nothing seen has no `bar` and cannot be chosen. */
function Day({
  number,
  bar,
  on,
  hold,
  choose,
}: {
  number: number
  bar: StatsBar | undefined
  on: boolean
  hold: (node: ViewNode | null) => void
  choose: () => void
}) {
  const choosing = useChoosing(on, choose)
  const face = (
    <>
      <Text
        className={cn('tabular-nums', bar ? 'font-strong' : 'text-fg-2')}
        maxFontSizeMultiplier={1.3}
      >
        {number}
      </Text>
      <View className="h-1.5 flex-row gap-0.5">
        {Array.from(
          { length: Math.min(bar?.value ?? 0, MOST_DOTS) },
          (_, i) => (
            <View key={i} className="size-1.5 rounded-full bg-brand-ink" />
          ),
        )}
      </View>
    </>
  )
  const box = 'min-h-12 items-center justify-center gap-0.5 rounded-sm'
  if (!bar)
    return (
      <View className={cn(box, 'border-[3px] border-transparent')}>{face}</View>
    )
  return (
    <Pressable
      ref={on ? hold : undefined}
      accessibilityRole="button"
      accessibilityLabel={bar.caption}
      accessibilityState={{ selected: on }}
      focusable
      {...choosing}
      className={cn(box, RING)}
    >
      {on && (
        <View className="absolute inset-0 rounded-[5px] border-2 border-brand bg-brand-tint" />
      )}
      {face}
    </Pressable>
  )
}
