import { useEffect, useRef, useState } from 'react'
import { ChartTable } from './chart-table'
import { formatNumber } from './format-number'
import { Avatar } from './person'

// A line per Presente over time (#611): "Satisfação nas últimas Sessões",
// "Notas por ano". Each line in her colour ends in her initial, and the
// legend names her beside her avatar (The One Color Per Person Rule). A
// missing point breaks her line. The drawing is for the eye; the table has
// a column per Presente. The points spread over the card's width (#1455),
// each slot at least `STEP` wide, so a few Sessions fill it and many
// scroll sideways; the text never scales with it.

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
const at = (
  index: number,
  value: number,
  max: number,
  left = SIDE,
  step = STEP,
) => ({
  x: left + index * step,
  y: PAD + PLOT - (max > 0 ? (value / max) * PLOT : 0),
})

/** The line through her points, broken at each gap. */
function pathOf(
  values: LineSeries['values'],
  max: number,
  left: number,
  step: number,
) {
  let path = ''
  let drawing = false
  values.forEach((value, index) => {
    if (value === null) return void (drawing = false)
    const { x, y } = at(index, value, max, left, step)
    path += `${drawing ? 'L' : 'M'}${x} ${y} `
    drawing = true
  })
  return path.trim()
}

/** Her line and, on her last point, her initial in her colour. */
function SeriesLine({
  series,
  max,
  left,
  step,
}: {
  series: LineSeries
  max: number
  left: number
  step: number
}) {
  const last = series.values.findLastIndex((value) => value !== null)
  const end =
    last < 0 ? null : at(last, series.values[last] ?? 0, max, left, step)
  return (
    <g>
      <path
        className={`${classOf(STROKE, series.person)} fill-none`}
        d={pathOf(series.values, max, left, step)}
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

/** The room the scale's labels take at the left, in px. */
const AXIS = 36

/** The scale at the left (#1362): the bottom and the top, each a faint
 * line across with its value ("0%", "100%"), so a line near the top reads
 * as high, not as the chart's middle. */
function Axis({
  top,
  width,
  format,
}: {
  top: number
  width: number
  format: (value: number) => string
}) {
  return (
    <g>
      {[...new Set([0, top])].map((value) => {
        const y = at(0, value, top).y
        return (
          <g key={value}>
            <line
              className="stroke-rule"
              strokeDasharray="2 3"
              x1={AXIS}
              x2={width}
              y1={y + 0.5}
              y2={y + 0.5}
            />
            <text
              className="fill-ink-2 text-tab tabular-nums"
              dominantBaseline="central"
              textAnchor="end"
              x={AXIS - 6}
              y={y}
            >
              {format(value)}
            </text>
          </g>
        )
      })}
    </g>
  )
}

/** The width the chart's box has, in px; 0 until it is measured. */
function useRoom() {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  useEffect(() => {
    const box = ref.current
    if (box === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setRoom(entry?.contentRect.width ?? 0),
    )
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return [ref, room] as const
}

export function LineChart({
  caption,
  head,
  labels,
  series,
  max,
  format = formatNumber,
  ticks = false,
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
  /** The scale at the left, its bottom and top written in `format`. */
  ticks?: boolean
}) {
  const top =
    max ??
    Math.max(0, ...series.flatMap((one) => one.values.map((v) => v ?? 0)))
  const left = SIDE + (ticks ? AXIS : 0)
  const [box, room] = useRoom()
  const gaps = Math.max(labels.length - 1, 0)
  const step =
    gaps > 0 ? Math.max(STEP, Math.floor((room - left - SIDE) / gaps)) : STEP
  const width = left + SIDE + gaps * step
  const height = PAD + PLOT + PAD + BOTTOM
  return (
    <figure className="m-0 flex w-full flex-col gap-sm">
      <div
        aria-label={caption}
        className="scrollbar-pointer overflow-x-auto"
        ref={box}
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
          {ticks && <Axis top={top} width={width} format={format} />}
          <line
            className="stroke-rule-strong"
            x1={ticks ? AXIS : 0}
            x2={width}
            y1={PAD + PLOT + 0.5}
            y2={PAD + PLOT + 0.5}
          />
          {labels.map((label, index) => (
            <text
              key={index}
              className="fill-ink-2 text-tab"
              textAnchor="middle"
              x={left + index * step}
              y={height - 4}
            >
              {label}
            </text>
          ))}
          {series.map((one) => (
            <SeriesLine
              key={one.person.name}
              series={one}
              max={top}
              left={left}
              step={step}
            />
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
