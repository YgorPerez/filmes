import { ChartTable } from './chart-table'
import { useScrollToLatest } from './scroll-to-latest'

// A year of Assistidas as a calendar (#611): a column per week, a row per
// weekday from Sunday, each day darker the more films it had (1, 2, 3, 4
// or more), under the chart's title. It fills the page's width (#927),
// and 53 weeks scroll sideways on a phone, opening on the week of the
// latest day with films (#1361). The drawing is for the eye; the
// table lists each day with films.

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
const STEP = 14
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
  const width = ((cells.at(-1)?.column ?? 0) + 1) * STEP
  const height = TOP + 7 * STEP
  const withFilms = days
    .filter((day) => day.count > 0)
    .toSorted((a, b) => utc(a.date) - utc(b.date))
  const lastDate = withFilms.at(-1)?.date
  const lastColumn = cells.find((cell) => cell.date === lastDate)?.column
  const scroller = useScrollToLatest<HTMLDivElement>(
    lastColumn === undefined ? 1 : ((lastColumn + 1) * STEP) / width,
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
                  x={cell.column * STEP}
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
                x={cell.column * STEP}
                y={TOP + cell.row * STEP}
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
