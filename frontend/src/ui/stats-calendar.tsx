import { AppLink } from '#/ui/app-link'
import type { StatsCalendar, StatsFilm } from '@filmes/engine'
import { CalendarHeat } from './kit/calendar-heat'
import { Columns, type ColumnItem } from './kit/columns'
import { StatsTitles } from './stats-ranking'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { monthName, STATS } from './stats.copy'

// The calendar of the Estatísticas (#621): the longest streak of weeks,
// the days with 2 or more films, Reprises against first viewings and, in a
// year, the films released in it; then the films per day (a year's heat),
// per month (per year of all time) and per weekday. No chart per week: 52
// numbered columns said less than the day heat above them (#1428).
// Without an Assistida with a date, there is nothing to draw.
// Each bar above 0 is a link to the films behind it (#1724): a `#part` of
// the page, whose block the CSS `:target` shows under the charts, so it
// works without JavaScript; "Fechar" goes back to the calendar.

/** A bar with the films it opens. */
interface Bar extends ColumnItem {
  /** The `#part` of its films. */
  readonly id: string
  readonly name: string
  readonly titles: readonly StatsFilm[]
}

const bar = (
  label: string,
  value: number,
  key: string,
  when: string,
  titles: readonly StatsFilm[] | undefined,
): Bar => {
  const id = `calendario-${key}`
  return {
    label,
    value,
    id,
    href: `#${id}`,
    name: STATS.calendar.bar(value, when),
    titles: titles ?? [],
  }
}

/** All time, the months summed per year. */
const yearsOf = (calendar: StatsCalendar): readonly Bar[] => {
  const counts = new Map<string, number>()
  for (const { month, viewings } of calendar.months)
    counts.set(
      month.slice(0, 4),
      (counts.get(month.slice(0, 4)) ?? 0) + viewings,
    )
  return [...counts].map(([year, value]) =>
    bar(
      year,
      value,
      year,
      STATS.calendar.inYearBar(year),
      calendar.titles.years[year],
    ),
  )
}

const monthsOf = (calendar: StatsCalendar): readonly Bar[] =>
  calendar.months.map((m) =>
    bar(
      monthName(m.month),
      m.viewings,
      m.month,
      STATS.calendar.inMonthBar(m.month),
      calendar.titles.months[m.month],
    ),
  )

const weekdaysOf = (calendar: StatsCalendar): readonly Bar[] =>
  calendar.weekdays.map((value, i) =>
    bar(
      STATS.calendar.weekdayNames[i] ?? String(i),
      value,
      `dia-${i + 1}`,
      STATS.calendar.onWeekday[i] ?? '',
      calendar.titles.weekdays[i],
    ),
  )

/** The films of each bar above 0, hidden until its link targets them. */
function BarFilms({ bars }: { bars: readonly Bar[] }) {
  return (
    <>
      {bars
        .filter((b) => b.value > 0)
        .map((b) => (
          <section
            key={b.id}
            id={b.id}
            aria-label={b.name}
            className="hidden scroll-mt-lg flex-col gap-xs rounded-plate bg-surface-2 p-sm target:flex"
          >
            <p className="text-meta-strong text-ink">{b.name}</p>
            <StatsTitles titles={b.titles} search={null} />
            <AppLink
              className="self-start py-2 text-control-s text-brand-ink"
              href="#calendario"
            >
              {STATS.calendar.closeBar}
            </AppLink>
          </section>
        ))}
    </>
  )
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
        items={weekdaysOf(calendar)}
      />
      <BarFilms bars={weekdaysOf(calendar)} />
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
    <>
      <Columns
        caption={copy.years}
        head={copy.yearsHead}
        items={yearsOf(calendar)}
      />
      <BarFilms bars={yearsOf(calendar)} />
    </>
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
        items={monthsOf(calendar)}
      />
      <BarFilms bars={monthsOf(calendar)} />
    </>
  )
}
