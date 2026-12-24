import { useMemo } from 'react'
import { crosshair, defineChart, lineY } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { scalePoint } from '@tanstack/charts/scales/point'
import { MONTHS } from '@filmes/finder/dates'
import type { StatsTrend } from '@filmes/finder/stats-trend'

// The line of each month in the Estatísticas (#3494, spec #3469, D18), drawn with TanStack Charts: a file of its own,
// loaded when the line comes on screen. The first line is whole and the second dashed, so neither needs its colour; the
// month she is on is velvet. By touch, by mouse and by the arrows.

const TALL = 200
/** How many months say their name under the line, about. */
const NAMED = 5

const PAINT = [
  { stroke: 'var(--color-fg)' },
  { stroke: 'var(--color-fg-2)', strokeDasharray: '6 4' },
] as const

/** "mar 2025". */
const shortMonth = (key: string) =>
  `${MONTHS[Number(key.slice(5)) - 1] ?? ''} ${key.slice(0, 4)}`

const chartOf = ({ lines, months }: StatsTrend) => {
  const every = Math.ceil(months.length / NAMED)
  return defineChart({
    marks: [
      crosshair({
        y: false,
        x: { stroke: 'var(--color-brand-ink)', strokeOpacity: 1 },
      }),
      ...lines.map(({ key, values }, i) =>
        lineY(
          values.map((value, at) => ({
            at,
            month: months[at]?.key ?? '',
            value,
          })),
          { id: key, x: 'month', y: 'value', ...PAINT[i % PAINT.length] },
        ),
      ),
    ],
    scales: {
      x: {
        scale: () => scalePoint(),
        axis: {
          ticks: {
            values: months
              .filter((_, at) => at % every === 0)
              .map(({ key }) => key),
            size: 0,
            format: shortMonth,
          },
        },
      },
      y: {
        // From zero, not from her quietest month.
        scale: scaleLinear().domain([
          0,
          Math.max(...lines.flatMap(({ values }) => values)),
        ]),
        nice: true,
        grid: { stroke: 'var(--color-line)' },
        axis: { ticks: { count: 2, size: 0 } },
      },
    },
    focus: 'group-x',
    maxFocusDistance: Number.POSITIVE_INFINITY,
  })
}

/** The names of the lines, each beside a piece of its own. */
function Names({ lines }: Pick<StatsTrend, 'lines'>) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-caption text-fg-2">
      {lines.map(({ key, label }, i) => (
        <li key={key} className="flex items-center gap-1.5">
          <svg width={24} height={4} aria-hidden="true">
            <path d="M0 2h24" strokeWidth={2} {...PAINT[i % PAINT.length]} />
          </svg>
          {label}
        </li>
      ))}
    </ul>
  )
}

export default function TrendLine({
  trend,
  name,
  at,
  onChoose,
}: {
  trend: StatsTrend
  name: string
  /** The place of the month whose numbers are said. */
  at: number
  onChoose: (at: number) => void
}) {
  const definition = useMemo(() => chartOf(trend), [trend])
  return (
    <div className="flex min-w-0 flex-col gap-1.5 font-ui">
      <p aria-live="polite" className="text-body-m font-bold text-fg">
        {trend.months[at]?.said}
      </p>
      <Names lines={trend.lines} />
      <Chart
        definition={definition}
        height={TALL}
        ariaLabel={name}
        onFocusChange={(point) => {
          if (point) onChoose(point.datum.at)
        }}
      />
    </div>
  )
}
