import type { StatsCalendar } from '@filmes/engine'
import { CalendarHeat } from './kit/calendar-heat'
import { Columns } from './kit/columns'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { monthName, STATS } from './stats.copy'

// The calendar of the Estatísticas (#621): the longest streak of weeks,
// the days with 2 or more films, Reprises against first viewings and, in a
// year, the films released in it; then the films per day (a year's heat),
// per month (per year of all time), per ISO week of the year and per
// weekday. Without an Assistida with a date, there is nothing to draw.

/** The ISO weeks of `year`: 53 when it starts on a Thursday, or on a
 * Wednesday in a leap year. */
const isoWeeksOf = (year: number) => {
  const day = new Date(Date.UTC(year, 0, 1)).getUTCDay()
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1
  return day === 4 || (leap && day === 3) ? 53 : 52
}

/** Every week of the year, the empty ones too: the engine lists only the
 * weeks with an Assistida. */
const weeksOf = (year: number, weeks: StatsCalendar['weeks']) => {
  const counts = new Map(weeks.map((w) => [w.week, w.viewings]))
  return Array.from({ length: isoWeeksOf(year) }, (_, i) => ({
    label: String(i + 1),
    value: counts.get(`${year}-W${String(i + 1).padStart(2, '0')}`) ?? 0,
  }))
}

/** A week's column, in px: the whole year fits the desktop's card, and a
 * phone scrolls to the latest week (#1361). */
const WEEK_SLOT = 18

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
  const { streak, repeats, released } = calendar
  if (streak === null) return null
  return (
    <Panel id="calendario" title={copy.title}>
      <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
        <StatTile value={streak.weeks} label={copy.streak(streak.weeks)} />
        <StatTile
          value={calendar.busyDays}
          label={copy.busyDays(calendar.busyDays)}
        />
        <StatTile value={repeats.first} label={copy.first(repeats.first)} />
        <StatTile
          value={repeats.repeats}
          label={copy.repeats(repeats.repeats)}
        />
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
      <p className="text-meta text-ink-2">
        {copy.streakSpan(streak.start, streak.end)}
      </p>
      {year === null && (
        <p className="text-meta text-ink-2">
          {copy.undated(repeats.first + repeats.repeats)}
        </p>
      )}
      {year === null ? (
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
          <Columns
            caption={copy.weeks}
            head={copy.weeksHead}
            items={weeksOf(year, calendar.weeks)}
            slot={WEEK_SLOT}
          />
        </>
      )}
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
