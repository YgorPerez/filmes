import { useMemo, type CSSProperties } from 'react'
import { defineChart, dot, lineY, ruleX } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { scalePoint } from '@tanstack/charts/scales/point'
import {
  mostOf,
  namedMonths,
  type StatsTrend,
} from '@filmes/finder/stats-trend'

// The line of each month in the Estatísticas (#3494, spec #3469, D18), drawn with TanStack Charts: a file of its own,
// loaded when the line comes on screen. The first line is whole and the second dashed, so neither needs its colour; the
// month she is on is velvet. She changes it by touching the line, by passing the mouse over it, or by the slider under
// it, which is the keyboard's and the screen reader's too: it says the month and its numbers. The table beside it has
// them all.

const TALL = 176

const PAINT = [
  { stroke: 'var(--color-fg)' },
  { stroke: 'var(--color-fg-2)', strokeDasharray: '6 4' },
] as const
const paintOf = (i: number) => PAINT[i % PAINT.length]
/** The names on the axes, as every other caption's. */
const CAPTION = { fontSize: 12.5, fontWeight: 500, opacity: 1 }
const CHOSEN = 'var(--color-brand-ink)'

const chartOf = ({ lines, months }: StatsTrend, at: number) => {
  const drawn = lines.map(({ key, values }) => ({
    key,
    points: values.map((value, place) => ({
      place,
      month: months[place]?.key ?? '',
      value,
    })),
  }))
  const names = new Map(namedMonths(months).map(({ key, name }) => [key, name]))
  return defineChart({
    marks: [
      ruleX([months[at]?.key ?? ''], {
        id: 'chosen',
        stroke: CHOSEN,
        strokeOpacity: 1,
      }),
      ...drawn.map(({ key, points }, i) =>
        lineY(points, {
          id: key,
          x: 'month',
          y: 'value',
          strokeWidth: 2,
          ...paintOf(i),
        }),
      ),
      dot(
        drawn.flatMap(({ points }) => points.slice(at, at + 1)),
        { id: 'chosen-dots', x: 'month', y: 'value', r: 4.5, fill: CHOSEN },
      ),
    ],
    scales: {
      x: {
        scale: scalePoint().domain(months.map(({ key }) => key)),
        axis: {
          ticks: {
            values: [...names.keys()],
            size: 0,
            format: (key: string) => names.get(key) ?? '',
          },
          tickLabels: CAPTION,
        },
      },
      y: {
        // From zero, not from her quietest month.
        scale: scaleLinear().domain([0, mostOf({ lines })]),
        nice: true,
        grid: { stroke: 'var(--color-line)' },
        axis: { ticks: { count: 2, size: 0 }, tickLabels: CAPTION },
      },
    },
    focus: 'group-x',
    focusRing: false,
    maxFocusDistance: Number.POSITIVE_INFINITY,
    // The slider under it has the keys.
    keyboard: false,
    tooltip: false,
    theme: { muted: 'var(--color-fg-2)' },
  })
}

type Drawn = {
  trend: StatsTrend
  /** The place of the month whose numbers are said. */
  at: number
}

export default function TrendLine({
  trend,
  name,
  at,
  onChoose,
}: Drawn & { name: string; onChoose: (at: number) => void }) {
  const last = trend.months.length - 1
  const said = trend.months[at]?.said
  const definition = useMemo(() => chartOf(trend, at), [trend, at])
  return (
    <div className="flex min-w-0 flex-col font-ui">
      <div aria-hidden="true" className="flex flex-col gap-1.5">
        {/* Room for two lines: a month with more to say moves nothing. */}
        <p className="min-h-11 text-body-m font-bold text-fg">{said}</p>
        <Names lines={trend.lines} />
        {/* A finger along the line chooses; the library leaves the browser free
            to take it for going back a page. */}
        <Chart
          className="touch-pan-y"
          definition={definition}
          height={TALL}
          ariaLabel={name}
          onFocusChange={(point) => {
            if (point) onChoose(point.datum.place)
          }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={last}
        value={at}
        aria-label={name}
        aria-valuetext={said}
        onChange={(event) => onChoose(Number(event.target.value))}
        className="panel-range min-h-control w-full cursor-pointer"
        style={{ '--fill-to': at / last } as CSSProperties}
      />
    </div>
  )
}

/** The names of the lines, each beside a piece of its own. */
function Names({ lines }: Pick<StatsTrend, 'lines'>) {
  return (
    <div className="flex gap-x-4 text-caption text-fg-2">
      {lines.map(({ key, label }, i) => (
        <span key={key} className="flex items-center gap-1.5">
          <svg width={24} height={4}>
            <path d="M0 2h24" strokeWidth={2} {...paintOf(i)} />
          </svg>
          {label}
        </span>
      ))}
    </div>
  )
}
