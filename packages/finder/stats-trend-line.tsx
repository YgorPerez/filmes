// The line of each month in the Estatísticas of the phone and the TV (#3496, spec #3469, D18), as the site's
// `trend-line.tsx`, in the app's own Views (`trend-line.ts` has the sums). The first line is thick and the second thin,
// so neither needs its colour; the month she is on is velvet, its numbers over the line. The phone chooses it by a touch
// or by the finger along the line, and TalkBack hears a slider; on the TV each month is a stop of the remote, as each
// bar of the charts is.
import { memo, useRef, useState, type ReactNode } from 'react'
import {
  Animated,
  Pressable,
  View,
  type GestureResponderEvent,
} from 'react-native'
import { cn } from './cn'
import { MONTHS } from './dates'
import type { ViewNode } from './native-refs'
import { Small } from './stats-behind'
import { ChosenFirst, useChoosing, useEntrance } from './stats-charts'
import { usePick, useStatsPlace } from './stats-place'
import type { StatsTrend } from './stats-trend'
import {
  monthAfter,
  monthSlider,
  monthUnder,
  trendPoint,
  trendStrokes,
  type TrendBox,
} from './trend-line'
import { Text } from './ui/text'

type LineProps = {
  trend: StatsTrend
  /** The place of the month whose numbers are said. */
  at: number
}

type ChoiceProps = LineProps & { choose: (month: string) => void }

export function TrendLine({ id, trend }: { id: string; trend: StatsTrend }) {
  const { tv } = useStatsPlace()
  const [picked, pick] = usePick(id)
  const found = trend.months.findIndex(({ key }) => key === picked)
  const at = found < 0 ? trend.months.length - 1 : found
  const Choice = tv ? Stops : Slider
  return <Choice trend={trend} at={at} choose={pick} />
}

/** How far across a finger goes before it follows the line; the page scrolls by one that goes up or down. */
const DRAG = 8

/** The phone's: one piece to TalkBack, which says each month. */
function Slider({ trend, at, choose }: ChoiceProps) {
  const [dragged, drag] = useState<number | null>(null)
  const [box, setBox] = useState<TrendBox | null>(null)
  const start = useRef({ x: 0, y: 0 })
  const under = ({ nativeEvent }: GestureResponderEvent) =>
    box ? monthUnder(nativeEvent.locationX, box.width, trend) : at
  const chooseAt = (place: number) => {
    const month = trend.months[place]
    if (month) choose(month.key)
  }
  return (
    <View
      accessible
      {...monthSlider(trend, at)}
      onAccessibilityAction={({ nativeEvent }) =>
        chooseAt(monthAfter(trend, at, nativeEvent.actionName))
      }
    >
      <Around trend={trend} at={dragged ?? at}>
        <View
          className="flex-1"
          onStartShouldSetResponderCapture={({ nativeEvent }) => {
            start.current = { x: nativeEvent.pageX, y: nativeEvent.pageY }
            // A touch alone is the piece's inside.
            return false
          }}
          onMoveShouldSetResponderCapture={({ nativeEvent }) => {
            const across = Math.abs(nativeEvent.pageX - start.current.x)
            const along = Math.abs(nativeEvent.pageY - start.current.y)
            return across > DRAG && across > along
          }}
          onResponderGrant={(event) => {
            drag(under(event))
            // True keeps the page from taking the finger back to scroll.
            return true
          }}
          onResponderMove={(event) => drag(under(event))}
          onResponderTerminationRequest={() => false}
          onResponderTerminate={() => drag(null)}
          onResponderRelease={(event) => {
            drag(null)
            chooseAt(under(event))
          }}
        >
          <View
            className="flex-1"
            onStartShouldSetResponder={() => true}
            onResponderRelease={(event) => chooseAt(under(event))}
          >
            <Drawing
              trend={trend}
              at={dragged ?? at}
              box={box}
              measured={setBox}
            />
          </View>
        </View>
      </Around>
    </View>
  )
}

/** The TV's: Left and Right go from a month to the next, each a button that says its numbers. */
function Stops({ trend, at, choose }: ChoiceProps) {
  const [box, setBox] = useState<TrendBox | null>(null)
  return (
    <Around trend={trend} at={at}>
      <ChosenFirst>
        {(hold) => (
          <View className="h-36 flex-row">
            {trend.months.map(({ key, said }, i) => (
              <Stop
                key={key}
                month={key}
                said={said}
                on={i === at}
                hold={hold}
                choose={choose}
              />
            ))}
          </View>
        )}
      </ChosenFirst>
      {/* Over the stops: the ring of a narrow month would cover its points. */}
      <Drawing trend={trend} at={at} box={box} measured={setBox} />
    </Around>
  )
}

/** Kept while neither chosen nor left: Sempre has more than a hundred. */
const Stop = memo(function Stop({
  month,
  said,
  on,
  hold,
  choose,
}: {
  month: string
  said: string
  on: boolean
  hold: (node: ViewNode | null) => void
  choose: (month: string) => void
}) {
  const choosing = useChoosing(on, () => choose(month))
  return (
    <Pressable
      ref={on ? hold : undefined}
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityState={{ selected: on }}
      focusable
      {...choosing}
      // No border for a ring, which would be wider than a month of many years: Android draws the TV's (`FocusOutline`).
      className="flex-1 rounded-sm"
    />
  )
})

const mostOf = ({ lines }: StatsTrend) =>
  Math.max(...lines.flatMap(({ values }) => values))

/** How thick each line is, and its colour. */
const PAINT = [
  { thick: 3, paint: 'bg-fg' },
  { thick: 1.5, paint: 'bg-fg-2' },
] as const
const paintOf = (i: number) => PAINT[i % PAINT.length] ?? PAINT[0]

/** What is around the drawing, for the eyes alone: a screen reader has it in the piece it is on. */
function Around({ trend, at, children }: LineProps & { children: ReactNode }) {
  return (
    <View className="gap-1.5">
      <View {...UNREAD} className="gap-1.5">
        {/* Room for two lines: a month with more to say moves nothing. */}
        <Text className="min-h-11 font-strong">{trend.months[at]?.said}</Text>
        <Names trend={trend} />
      </View>
      <View className="h-36">{children}</View>
      <Under months={trend.months} />
    </View>
  )
}

const UNREAD = {
  importantForAccessibility: 'no-hide-descendants',
  'aria-hidden': true,
} as const

/** The names of the lines, each beside a piece of its own, and what the top of the drawing is worth. */
function Names({ trend }: { trend: StatsTrend }) {
  return (
    <View className="flex-row flex-wrap gap-x-4">
      {trend.lines.map(({ key, label }, i) => {
        const { thick, paint } = paintOf(i)
        return (
          <View key={key} className="flex-row items-center gap-1.5">
            <View className={cn('w-6', paint)} style={{ height: thick }} />
            <Small>{label}</Small>
          </View>
        )
      })}
      <Small className="grow text-right tabular-nums">
        {mostOf(trend).toLocaleString('pt-BR')}
      </Small>
    </View>
  )
}

/** The lines, from zero to the tallest month, and the month she is on. */
function Drawing({
  trend,
  at,
  box,
  measured,
}: LineProps & {
  box: TrendBox | null
  measured: (box: TrendBox) => void
}) {
  return (
    <View
      {...UNREAD}
      className="pointer-events-none absolute inset-0 border-y border-t-line border-b-line-strong"
    >
      <View
        className="flex-1"
        onLayout={({ nativeEvent: { layout } }) =>
          measured({ width: layout.width, tall: layout.height })
        }
      >
        {box && (
          <>
            <Lines trend={trend} box={box} />
            <Mark trend={trend} at={at} box={box} />
          </>
        )}
      </View>
    </View>
  )
}

type DrawnProps = { trend: StatsTrend; box: TrendBox }

function Lines({ trend, box }: DrawnProps) {
  const grown = useEntrance()
  const most = mostOf(trend)
  return (
    <Animated.View
      style={{
        height: box.tall,
        transform: [{ scaleY: grown }],
        transformOrigin: 'bottom',
      }}
    >
      {trend.lines.map(({ key, values }, i) => {
        const { thick, paint } = paintOf(i)
        return trendStrokes(values, most, box).map(({ x, y, long, turn }) => (
          <View
            key={`${key} ${x}`}
            className={cn('absolute rounded-full', paint)}
            // Half its thickness past each point, so that two meet round.
            style={{
              left: x - (long + thick) / 2,
              top: y - thick / 2,
              width: long + thick,
              height: thick,
              transform: [{ rotate: `${turn}deg` }],
            }}
          />
        ))
      })}
    </Animated.View>
  )
}

const DOT = 9

function Mark({ trend, at, box }: DrawnProps & { at: number }) {
  const most = mostOf(trend)
  const points = trend.lines.map(({ key, values }) => ({
    key,
    ...trendPoint(values, at, most, box),
  }))
  return (
    <>
      <View
        testID="trend-mark"
        className="absolute inset-y-0 w-px bg-brand-ink"
        style={{ left: (points[0]?.x ?? 0) - 0.5 }}
      />
      {points.map(({ key, x, y }) => (
        <View
          key={key}
          className="absolute rounded-full bg-brand-ink"
          style={{
            left: x - DOT / 2,
            top: y - DOT / 2,
            width: DOT,
            height: DOT,
          }}
        />
      ))}
    </>
  )
}

/** How many months say their name under the line, at most. */
const NAMED = 5

/** Some of the months, each under its place and none past the ends. */
function Under({ months }: Pick<StatsTrend, 'months'>) {
  const every = Math.ceil(months.length / NAMED)
  return (
    <View {...UNREAD}>
      {/* The height of a name, which the ones in their places give not. */}
      <Small maxFontSizeMultiplier={1.2}> </Small>
      {months.map(({ key }, i) =>
        i % every === 0 ? (
          <Small
            key={key}
            className="absolute"
            style={{
              left: `${(100 * (i + 0.5)) / months.length}%`,
              transform: [
                { translateX: `-${(100 * i) / (months.length - 1)}%` },
              ],
            }}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            {MONTHS[Number(key.slice(5)) - 1]} {key.slice(0, 4)}
          </Small>
        ) : null,
      )}
    </View>
  )
}
