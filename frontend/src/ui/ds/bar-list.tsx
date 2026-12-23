import { AppLink } from './button'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { FoldRow } from './fold-row'
import { formatNumber, ties } from './nota'
import { FilmCover } from './film-cover'
import { Columns, ChartTable } from './stat-tile'
import { Avatar } from './avatar'
import { useScrollToLatest } from './sheet-behaviour'
import { HALVES, starsText } from '@filmes/finder/stars'

// A ranking (#611): each row a label, a bar as long as its share of the first and the number, with a link and a
// film's tape when it has them ("Diretores mais vistos", "Filmes mais Trocados"). The list is the text a screen
// reader reads; the bar is drawn for the eye only. When every value ties (five directors at 9, one film at 1), the
// bars would all be full and say nothing: the list goes without them (#1362).

export interface BarItem {
  readonly label: string
  readonly value: number
  /** Where the label goes: the Pessoa's, the film's page. */
  readonly href?: string
  /** A line under the label: who swapped the film (#1428). */
  readonly detail?: string
  /** Details revealed by opening the row. */
  readonly expanded?: ReactNode
  /** A film's poster, or `null` for its title on the tape. Left out, the
   * row has no tape. */
  readonly poster?: string | null
}

// One class per person colour, written out so Tailwind finds them.
const FILL = [
  'fill-person-1',
  'fill-person-2',
  'fill-person-3',
  'fill-person-4',
  'fill-person-5',
  'fill-person-6',
]

/** The bar: its length is `share` (0 to 1) of the row's width, in ink's
 * stamp or a Pessoa's colour. The Estatísticas' progress draws its "n de
 * N" with it too (#621). */
export function Bar({ share, color }: { share: number; color?: number }) {
  return (
    <svg aria-hidden="true" className="h-2 w-full" focusable="false">
      <rect className="fill-surface-2" height="100%" rx="2" width="100%" />
      <rect
        className={
          color === undefined ? 'fill-stamp' : FILL[(color - 1) % FILL.length]
        }
        height="100%"
        rx="2"
        width={`${Math.max(share * 100, share > 0 ? 1 : 0)}%`}
      />
    </svg>
  )
}

function Row({
  item,
  max,
  color,
  bar,
  format,
}: {
  item: BarItem
  max: number
  color?: number
  /** Whether the row draws its bar. */
  bar: boolean
  format: (value: number) => ReactNode
}) {
  const summary = (
    <span className="flex min-w-0 flex-1 flex-col gap-2xs">
      <span className="flex items-baseline justify-between gap-sm text-body">
        {item.href ? (
          <AppLink
            className="inline-flex min-h-11 min-w-0 items-center wrap-anywhere text-ink underline"
            href={item.href}
          >
            {item.label}
          </AppLink>
        ) : (
          <span className="min-w-0 wrap-anywhere text-ink">{item.label}</span>
        )}
        <span className="font-display text-meta-strong text-ink tabular-nums">
          {format(item.value)}
        </span>
      </span>
      {item.detail === undefined ? null : (
        <span className="text-meta text-ink-2">{item.detail}</span>
      )}
      {bar && <Bar share={max > 0 ? item.value / max : 0} color={color} />}
    </span>
  )
  return (
    <li className="flex items-center gap-sm">
      {item.poster === undefined ? null : (
        <FilmCover
          small
          poster={item.poster}
          title={item.label}
          sizes="40px"
          className="w-10"
        />
      )}
      {item.expanded === undefined ? (
        summary
      ) : (
        <FoldRow rule={false} className="min-w-0 flex-1" summary={summary}>
          {item.expanded}
        </FoldRow>
      )}
    </li>
  )
}

export function BarList({
  caption,
  items,
  color,
  max: scale,
  start,
  flat,
  format = formatNumber,
}: {
  /** The list's name, for a screen reader; the page titles it on screen. */
  caption: string
  /** In the order to show, the biggest usually first. */
  items: readonly BarItem[]
  /** A Pessoa's colour, 1 to 6, when the list is hers beside another's
   * (#622); left out, the bars are the stamp. */
  color?: number
  /** The value of a full bar, when the list goes on in another one (the
   * rest under "Ver todos", #1289); left out, its biggest value. */
  max?: number
  /** The first row's number, when the list goes on from another one. */
  start?: number
  /** Whether every value of the whole list ties, so no row draws a bar;
   * left out, whether every value of `items` does. */
  flat?: boolean
  /** How a value is written; a mean Nota is a `Stars` (#2966). */
  format?: (value: number) => ReactNode
}) {
  const max = scale ?? Math.max(0, ...items.map((item) => item.value))
  const bars = !(flat ?? ties(items))
  return (
    <ol
      aria-label={caption}
      data-chart
      start={start}
      className="flex flex-col gap-md"
    >
      {items.map((item) => (
        <Row
          key={`${item.label}-${item.href ?? ''}`}
          item={item}
          max={max}
          color={color}
          bar={bars}
          format={format}
        />
      ))}
    </ol>
  )
}

// How her Notas spread over the stars (#611, #2966): ten columns, one per half star.

/** The table's headers. */
const HEAD = ['Estrelas', 'Filmes'] as const

export function Histogram({
  caption,
  counts,
}: {
  caption: string
  /** How many films got each Nota: index 0 is half a star, index 9 is 5. */
  counts: readonly number[]
}) {
  return (
    <Columns
      caption={caption}
      head={HEAD}
      items={HALVES.map((rating, index) => ({
        label: starsText(rating),
        value: counts[index] ?? 0,
      }))}
    />
  )
}

// How two Pessoas' Notas spread over the stars, side by side (#622): one slot per half star with a column for each, in her
// colour, its height the share of her Notas that got it, so a Pessoa with ten times the Notas does not drown the
// other. The legend gives each one's initial; the table says every share.

export interface HistogramSeries {
  readonly person: {
    readonly color: number
    readonly initial: string
    readonly name: string
  }
  /** How many films got each Nota: index 0 is half a star, index 9 is 5. */
  readonly counts: readonly number[]
}

// One class per person colour, written out so Tailwind finds them.
const HISTOGRAM_PAIR_FILL = [
  'bg-person-1',
  'bg-person-2',
  'bg-person-3',
  'bg-person-4',
  'bg-person-5',
  'bg-person-6',
]

/** The plot's height, in px: tall enough that a Nota with a tenth of her
 * Notas is a column one reads (#1455). */
const PLOT = 176

/** Her share of Notas on each half star, 0 to 1. */
const sharesOf = (counts: readonly number[]) => {
  const total = counts.reduce((sum, n) => sum + n, 0)
  return Array.from({ length: 10 }, (_, index) =>
    total > 0 ? (counts[index] ?? 0) / total : 0,
  )
}

const percent = (share: number) => `${Math.round(share * 100)}%`

export function HistogramPair({
  caption,
  series,
}: {
  caption: string
  /** The two Pessoas, in the order of the page. */
  series: readonly [HistogramSeries, HistogramSeries]
}) {
  const shares = series.map((s) => sharesOf(s.counts))
  const max = Math.max(0, ...shares.flat())
  return (
    <figure className="m-0 flex w-full flex-col gap-sm">
      <ul className="flex flex-wrap gap-md text-meta text-ink-2">
        {series.map(({ person }) => (
          <li key={person.name} className="flex items-center gap-2xs">
            <Avatar person={person} />
            {person.name}
          </li>
        ))}
      </ul>
      {/* Boxes, not an SVG, so the plot takes the card's width and the
       * numbers never scale with it (#1455). */}
      <div aria-hidden="true" className="grid w-full grid-cols-10">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="flex min-w-0 flex-col items-center">
            <div
              className="flex w-full items-end justify-center gap-px border-b border-rule-strong"
              style={{ height: PLOT }}
            >
              {series.map(({ person }, side) => (
                <span
                  key={person.name}
                  className={`block w-[38%] max-w-5 rounded-t-plate ${HISTOGRAM_PAIR_FILL[(person.color - 1) % HISTOGRAM_PAIR_FILL.length]}`}
                  style={{
                    height: `${max > 0 ? ((shares[side]?.[index] ?? 0) / max) * PLOT : 0}px`,
                  }}
                />
              ))}
            </div>
            <span className="pt-2xs text-tab text-ink-2">
              {starsText(index + 1)}
            </span>
          </div>
        ))}
      </div>
      <ChartTable
        caption={caption}
        head={['Estrelas', ...series.map((s) => s.person.name)]}
        rows={Array.from({ length: 10 }, (_, index) => [
          starsText(index + 1),
          ...shares.map((s) => percent(s[index] ?? 0)),
        ])}
      />
    </figure>
  )
}

// A line per Presente over time (#611): "Satisfação nas últimas Sessões", "Notas por ano". Each line in her colour
// ends in her initial, and the legend names her beside her avatar (The One Color Per Person Rule). A missing point
// breaks her line. The drawing is for the eye; the table has a column per Presente. The points spread over the card's
// width (#1455), each slot at least `STEP` wide, so a few Sessions fill it and many scroll sideways; the text never
// scales with it.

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
const LINE_CHART_FILL = [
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
const LINE_CHART_PLOT = 120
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
  y: PAD + LINE_CHART_PLOT - (max > 0 ? (value / max) * LINE_CHART_PLOT : 0),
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
            className={classOf(LINE_CHART_FILL, series.person)}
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
  const height = PAD + LINE_CHART_PLOT + PAD + BOTTOM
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
            y1={PAD + LINE_CHART_PLOT + 0.5}
            y2={PAD + LINE_CHART_PLOT + 0.5}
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

// A year of Assistidas as a calendar (#611): a column per week, a row per weekday from Sunday, each day darker the
// more films it had (1, 2, 3, 4 or more), under the chart's title. It fills the page's width (#927), and 53 weeks
// scroll sideways on a phone, opening on the week of the latest day with films (#1361). The drawing is for the eye;
// the table lists each day with films.

export interface CalendarDay {
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly count: number
}

const MONTHS = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
]

/** A day's square, the step to the next, and the month row on top, in px. */
const CELL = 12
const CALENDAR_HEAT_STEP = 14
const TOP = 16
const DAY_MS = 86_400_000

/** The opacity of the `stamp` fill by films that day: none, 1, 2, 3, 4+. */
const LEVEL = ['', 'opacity-40', 'opacity-60', 'opacity-80', 'opacity-100']

/** A day's fill: `surface-2` without films, else `stamp` by how many. */
const fillOf = (count: number) =>
  count > 0 ? `fill-stamp ${LEVEL[Math.min(count, 4)]}` : 'fill-surface-2'

const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)

/** "5 de dez.": the day and the month, as the table says it. */
const dayName = (date: string) => {
  const [, month = 1, day = 1] = date.split('-').map(Number)
  return `${day} de ${MONTHS[month - 1]}`
}

/** Each day of `year`, with its week column and weekday row. */
function daysOf(year: number) {
  const first = Date.UTC(year, 0, 1)
  const offset = new Date(first).getUTCDay()
  const length = Date.UTC(year + 1, 0, 1) - first
  return Array.from({ length: length / DAY_MS }, (_, index) => {
    const at = new Date(first + index * DAY_MS)
    return {
      date: at.toISOString().slice(0, 10),
      column: Math.floor((index + offset) / 7),
      row: (index + offset) % 7,
      monthStart: at.getUTCDate() === 1 ? at.getUTCMonth() : null,
    }
  })
}

export function CalendarHeat({
  caption,
  year,
  days,
}: {
  caption: string
  year: number
  /** The days with films; a day left out had none. */
  days: readonly CalendarDay[]
}) {
  const counts = new Map(days.map((day) => [day.date, day.count]))
  const cells = daysOf(year)
  const width = ((cells.at(-1)?.column ?? 0) + 1) * CALENDAR_HEAT_STEP
  const height = TOP + 7 * CALENDAR_HEAT_STEP
  const withFilms = days
    .filter((day) => day.count > 0)
    .toSorted((a, b) => utc(a.date) - utc(b.date))
  const lastDate = withFilms.at(-1)?.date
  const lastColumn = cells.find((cell) => cell.date === lastDate)?.column
  const scroller = useScrollToLatest<HTMLDivElement>(
    lastColumn === undefined
      ? 1
      : ((lastColumn + 1) * CALENDAR_HEAT_STEP) / width,
  )
  return (
    <figure data-chart className="m-0 flex w-full flex-col gap-xs">
      {/* The title the eye reads; the table's caption is the one a screen
       * reader reads. */}
      <p aria-hidden="true" className="text-meta font-semibold text-ink">
        {caption}
      </p>
      <div
        aria-label={caption}
        className="scrollbar-pointer w-full overflow-x-auto"
        ref={scroller}
        role="region"
        tabIndex={0}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          className="block h-auto w-full"
          style={{ minWidth: width }}
          viewBox={`0 0 ${width} ${height}`}
        >
          {cells.map((cell) => (
            <g key={cell.date}>
              {cell.monthStart === null ? null : (
                <text
                  className="fill-ink-2 text-tab"
                  x={cell.column * CALENDAR_HEAT_STEP}
                  y={TOP - 4}
                >
                  {MONTHS[cell.monthStart]}
                </text>
              )}
              <rect
                className={fillOf(counts.get(cell.date) ?? 0)}
                height={CELL}
                rx="2"
                width={CELL}
                x={cell.column * CALENDAR_HEAT_STEP}
                y={TOP + cell.row * CALENDAR_HEAT_STEP}
              />
            </g>
          ))}
        </svg>
      </div>
      <ChartTable
        caption={caption}
        head={['Dia', 'Filmes']}
        rows={withFilms.map((day) => [dayName(day.date), day.count])}
      />
    </figure>
  )
}
