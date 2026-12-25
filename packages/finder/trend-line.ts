import { STATS_PAGE } from './stats-page.ts'
import type { StatsTrend } from './stats-trend.ts'

// The line of each month as the phone and the TV draw it (#3496, spec #3469, D18): what TalkBack is told, and the sums
// of the drawing (`stats-trend-line.tsx`). The app has no SVG, so a line is Views, each turned from a month to the next.
// Every month has a part of the width as large as the others', and its point is in the middle of it.

const lastOf = ({ months }: StatsTrend) => months.length - 1

/** What makes the line a slider to a screen reader: Android reads the label, then the value. */
export const monthSlider = (trend: StatsTrend, at: number) => ({
  accessibilityRole: 'adjustable' as const,
  accessibilityLabel: trend.title,
  accessibilityValue: { text: trend.months[at]?.said },
  accessibilityActions: [
    { name: 'increment', label: STATS_PAGE.nextMonth },
    { name: 'decrement', label: STATS_PAGE.previousMonth },
  ],
})

/** Where one of the slider's actions takes it. */
export const monthAfter = (trend: StatsTrend, at: number, action: string) =>
  action === 'increment' ? Math.min(lastOf(trend), at + 1) : Math.max(0, at - 1)

/** The month `x` across a drawing `width` wide. */
export const monthUnder = (x: number, width: number, trend: StatsTrend) =>
  Math.min(
    lastOf(trend),
    Math.max(0, Math.floor((x / width) * trend.months.length)),
  )

export interface TrendBox {
  readonly width: number
  readonly tall: number
}

/** The point of a month in the drawing, `most` at the top. */
export const trendPoint = (
  values: ReadonlyArray<number>,
  at: number,
  most: number,
  { width, tall }: TrendBox,
) => ({
  x: ((at + 0.5) / values.length) * width,
  y: tall * (1 - (values[at] ?? 0) / most),
})

/** The straight pieces of a line: the middle of each, how long it is and its turn in degrees. */
export function trendStrokes(
  values: ReadonlyArray<number>,
  most: number,
  box: TrendBox,
) {
  const points = values.flatMap((value, at) =>
    // Between two months alike it only prolongs a flat piece.
    values[at - 1] === value && values[at + 1] === value
      ? []
      : [trendPoint(values, at, most, box)],
  )
  return points.slice(1).map((to, i) => {
    const from = points[i] ?? to
    const across = to.x - from.x
    const down = to.y - from.y
    return {
      x: from.x + across / 2,
      y: from.y + down / 2,
      long: Math.hypot(across, down),
      turn: (Math.atan2(down, across) * 180) / Math.PI,
    }
  })
}
