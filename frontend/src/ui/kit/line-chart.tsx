import { ChartTable } from './chart-table'
import { formatNumber } from './format-number'
import { Avatar } from './person'

// A line per Presente over time (#611): "Satisfação nas últimas Sessões",
// "Notas por ano". Each line in her colour ends in her initial, and the
// legend names her beside her avatar (The One Color Per Person Rule). A
// missing point breaks her line. The drawing is for the eye; the table has
// a column per Presente.

interface Person {
  readonly color: number
  readonly initial: string
  readonly name: string
}

export interface LineSeries {
  readonly person: Person
  /** One per label; `null` where she has no point. */
  readonly values: ReadonlyArray<number | null>
}

// One class per person colour, written out so Tailwind finds them.
const STROKE = [
  'stroke-person-1',
  'stroke-person-2',
  'stroke-person-3',
  'stroke-person-4',
  'stroke-person-5',
  'stroke-person-6',
]
const FILL = [
  'fill-person-1',
  'fill-person-2',
  'fill-person-3',
  'fill-person-4',
  'fill-person-5',
  'fill-person-6',
]
const classOf = (classes: string[], person: Person) =>
  classes[(person.color - 1) % classes.length]

/** A label's slot, the plot's height and the margins round it, in px. The
 * side margin is half a label ("20 nov"), so the first and last are whole. */
const STEP = 56
const PLOT = 120
const PAD = 14
const SIDE = 24
const BOTTOM = 18

/** Where a point goes: its slot and its height between 0 and `max`. */
const at = (index: number, value: number, max: number) => ({
  x: SIDE + index * STEP,
  y: PAD + PLOT - (max > 0 ? (value / max) * PLOT : 0),
})

/** The line through her points, broken at each gap. */
function pathOf(values: LineSeries['values'], max: number) {
  let path = ''
  let drawing = false
  values.forEach((value, index) => {
    if (value === null) return void (drawing = false)
    const { x, y } = at(index, value, max)
    path += `${drawing ? 'L' : 'M'}${x} ${y} `
    drawing = true
  })
  return path.trim()
}

/** Her line and, on her last point, her initial in her colour. */
function SeriesLine({ series, max }: { series: LineSeries; max: number }) {
  const last = series.values.findLastIndex((value) => value !== null)
  const end = last < 0 ? null : at(last, series.values[last] ?? 0, max)
  return (
    <g>
      <path
        className={`${classOf(STROKE, series.person)} fill-none`}
        d={pathOf(series.values, max)}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.5"
      />
      {end ? (
        <g>
          <circle
            className={classOf(FILL, series.person)}
            cx={end.x}
            cy={end.y}
            r="9"
          />
          <text
            className="fill-on-person font-display text-avatar"
            dominantBaseline="central"
            textAnchor="middle"
            x={end.x}
            y={end.y}
          >
            {series.person.initial}
          </text>
        </g>
      ) : null}
    </g>
  )
}

export function LineChart({
  caption,
  head,
  labels,
  series,
  max,
  format = formatNumber,
}: {
  caption: string
  /** What a label is, the table's first header ("Sessão", "Ano"). */
  head: string
  labels: readonly string[]
  series: readonly LineSeries[]
  /** The top of the scale; the highest value when left out. */
  max?: number
  /** How a value is written in the table ("75%"). */
  format?: (value: number) => string
}) {
  const top =
    max ??
    Math.max(0, ...series.flatMap((one) => one.values.map((v) => v ?? 0)))
  const width = SIDE * 2 + Math.max(labels.length - 1, 0) * STEP
  const height = PAD + PLOT + PAD + BOTTOM
  return (
    <figure className="m-0 flex flex-col gap-sm">
      <div
        aria-label={caption}
        className="scrollbar-pointer overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          width={width}
        >
          <line
            className="stroke-rule-strong"
            x1="0"
            x2={width}
            y1={PAD + PLOT + 0.5}
            y2={PAD + PLOT + 0.5}
          />
          {labels.map((label, index) => (
            <text
              key={index}
              className="fill-ink-2 text-tab"
              textAnchor="middle"
              x={SIDE + index * STEP}
              y={height - 4}
            >
              {label}
            </text>
          ))}
          {series.map((one) => (
            <SeriesLine key={one.person.name} series={one} max={top} />
          ))}
        </svg>
      </div>
      <ul aria-hidden="true" className="flex flex-wrap gap-md">
        {series.map(({ person }) => (
          <li
            key={person.name}
            className="flex items-center gap-xs text-meta text-ink"
          >
            <Avatar person={person} />
            {person.name}
          </li>
        ))}
      </ul>
      <ChartTable
        caption={caption}
        head={[head, ...series.map(({ person }) => person.name)]}
        rows={labels.map((label, index) => [
          label,
          ...series.map(({ values }) => {
            const value = values[index]
            return value == null ? '—' : format(value)
          }),
        ])}
      />
    </figure>
  )
}
