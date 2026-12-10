import type { StatsCalendar } from '@filmes/engine'
import { CalendarHeat } from './kit/calendar-heat'
import { Columns } from './kit/columns'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { monthName, STATS } from './stats.copy'

// The calendar of the Estatísticas (#621): the longest streak of weeks,
// the days with 2 or more films, Reprises against first viewings and, in a
// year, the films released in it; then the films per day (a year's heat),
// per month (per year of all time) and per weekday. No chart per week: 52
// numbered columns said less than the day heat above them (#1428).
// Without an Assistida with a date, there is nothing to draw.

/** All time, the months summed per year. */
const yearsOf = (months: StatsCalendar['months']) => {
  const counts = new Map<string, number>()
  for (const { month, viewings } of months)
    counts.set(
      month.slice(0, 4),
      (counts.get(month.slice(0, 4)) ?? 0) + viewings,
    )
  return [...counts].map(([label, value]) => ({ label, value }))
}

export function CalendarSlip({
  calendar,
  year,
}: {
  calendar: StatsCalendar
  /** The year shown; null is all time. */
  year: number | null
}) {
  const copy = STATS.calendar
  const { streak, repeats } = calendar
  if (streak === null) return null
  return (
    <Panel id="calendario" title={copy.title}>
      <CalendarTiles calendar={calendar} year={year} />
      <p className="text-meta text-ink-2">
        {copy.streakSpan(streak.start, streak.end)}
      </p>
      {year === null && (
        <p className="text-meta text-ink-2">
          {copy.undated(repeats.first + repeats.repeats)}
        </p>
      )}
      <CalendarCharts calendar={calendar} year={year} />
      <Columns
        caption={copy.weekdays}
        head={copy.weekdaysHead}
        items={calendar.weekdays.map((value, i) => ({
          label: copy.weekdayNames[i] ?? String(i),
          value,
        }))}
      />
    </Panel>
  )
}

type CalendarProps = {
  calendar: StatsCalendar
  year: number | null
}

/** The streak, the busy days, first times and repeats and, in a year,
 * the films released in it. */
function CalendarTiles({ calendar, year }: CalendarProps) {
  const copy = STATS.calendar
  const { streak, repeats, released } = calendar
  if (streak === null) return null
  return (
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
      <StatTile value={streak.weeks} label={copy.streak(streak.weeks)} />
      <StatTile
        value={calendar.busyDays}
        label={copy.busyDays(calendar.busyDays)}
      />
      <StatTile value={repeats.first} label={copy.first(repeats.first)} />
      <StatTile value={repeats.repeats} label={copy.repeats(repeats.repeats)} />
      {year !== null && released !== null && (
        <>
          <StatTile
            value={released.inYear}
            label={copy.inYear(year, released.inYear)}
          />
          <StatTile
            value={released.earlier}
            label={copy.earlier(released.earlier)}
          />
        </>
      )}
    </div>
  )
}

/** All time: the years; a year: its heatmap and its months. */
function CalendarCharts({ calendar, year }: CalendarProps) {
  const copy = STATS.calendar
  return year === null ? (
    <Columns
      caption={copy.years}
      head={copy.yearsHead}
      items={yearsOf(calendar.months)}
    />
  ) : (
    <>
      <CalendarHeat
        caption={copy.heat(year)}
        year={year}
        days={calendar.days.map((d) => ({
          date: d.date,
          count: d.viewings,
        }))}
      />
      <Columns
        caption={copy.months}
        head={copy.monthsHead}
        items={calendar.months.map((m) => ({
          label: monthName(m.month),
          value: m.viewings,
        }))}
      />
    </>
  )
}
