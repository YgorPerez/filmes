// Calendar (#614): her Assistidas of the set per month, ISO week and
// weekday, the days with 2 or more films, the longest streak of ISO weeks
// in a row with one, Reprises against first viewings, films released in
// the year against older ones, and every year she has an Assistida in
// (the tabs of her page). Já vistos without a day are in no calendar.

import { Effect } from 'effect'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { num } from '../../sqlite/row.ts'
import { asJson, NOT_SHOW, type FilmSet, type Viewing } from '../film-set.ts'
import { filmRows, statsFilm, type StatsFilm } from '../ranking.ts'
import { followsWeek, isoWeek, mondayOf, weekday } from '../weeks.ts'

export interface StatsMonth {
  /** `YYYY-MM`. */
  readonly month: string
  readonly viewings: number
}

export interface StatsWeek {
  /** ISO week, `YYYY-Www`. */
  readonly week: string
  readonly viewings: number
}

export interface StatsDay {
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly viewings: number
}

export interface StatsStreak {
  readonly weeks: number
  /** Her first and last Assistida in it, `YYYY-MM-DD`. */
  readonly start: string
  readonly end: string
}

export interface StatsCalendar {
  /** Every month of the year, or all time from her first to her last;
   * none without Assistidas. */
  readonly months: ReadonlyArray<StatsMonth>
  /** Only the weeks with an Assistida. */
  readonly weeks: ReadonlyArray<StatsWeek>
  /** Monday to Sunday; none without Assistidas. */
  readonly weekdays: ReadonlyArray<number>
  /** Each day with an Assistida, the oldest first: the calendar heat. */
  readonly days: ReadonlyArray<StatsDay>
  /** Days with 2 or more films. */
  readonly busyDays: number
  /** The longest, the earliest on a tie; null without Assistidas. */
  readonly streak: StatsStreak | null
  readonly repeats: { readonly first: number; readonly repeats: number }
  /** Films of a year released in it or before it; null all time. */
  readonly released: {
    readonly inYear: number
    readonly earlier: number
  } | null
  /** Every year she has an Assistida in, the oldest first. */
  readonly years: ReadonlyArray<number>
  /** The films behind each bar (#1724): per year (`YYYY`), per month
   * (`YYYY-MM`, only those with an Assistida) and per weekday (Monday
   * first): every film of her Assistidas there, each once, the most
   * recently watched first. */
  readonly titles: StatsCalendarTitles
}

export interface StatsCalendarTitles {
  readonly years: Readonly<Record<string, ReadonlyArray<StatsFilm>>>
  readonly months: Readonly<Record<string, ReadonlyArray<StatsFilm>>>
  readonly weekdays: ReadonlyArray<ReadonlyArray<StatsFilm>>
}

const RELEASED = `
SELECT coalesce(sum(f.ano = ?2), 0) AS no_ano, coalesce(sum(f.ano < ?2), 0) AS antes
FROM json_each(?1) j JOIN filmes f ON f.id = j.value
`

const YEARS = `SELECT DISTINCT CAST(substr(data, 1, 4) AS INTEGER) AS ano
  FROM assistidas WHERE pessoa = ?1 AND NOT (?2 AND privada) AND ${NOT_SHOW}
  ORDER BY ano`

const tally = <K>(keys: ReadonlyArray<K>): Map<K, number> => {
  const counts = new Map<K, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return counts
}

/** Each month from `first` to `last`, both `YYYY-MM`. */
const monthRange = (first: string, last: string): Array<string> => {
  const months: Array<string> = []
  let [year, month] = first.split('-').map(Number) as [number, number]
  for (let key = first; key <= last;) {
    months.push(key)
    ;[year, month] = month === 12 ? [year + 1, 1] : [year, month + 1]
    key = `${year}-${String(month).padStart(2, '0')}`
  }
  return months
}

const months = (set: FilmSet): ReadonlyArray<StatsMonth> => {
  const keys = set.viewings.map((v) => v.date.slice(0, 7))
  const [first, last] = [keys[0], keys.at(-1)]
  if (first === undefined || last === undefined) return []
  const range =
    set.year === null
      ? monthRange(first, last)
      : monthRange(`${set.year}-01`, `${set.year}-12`)
  const counts = tally(keys)
  return range.map((month) => ({ month, viewings: counts.get(month) ?? 0 }))
}

const weeks = (viewings: ReadonlyArray<Viewing>): ReadonlyArray<StatsWeek> =>
  [...tally(viewings.map((v) => isoWeek(v.date)))].map(([week, n]) => ({
    week,
    viewings: n,
  }))

const weekdays = (viewings: ReadonlyArray<Viewing>): ReadonlyArray<number> => {
  if (viewings.length === 0) return []
  const counts = tally(viewings.map((v) => weekday(v.date)))
  return Array.from({ length: 7 }, (_, day) => counts.get(day) ?? 0)
}

interface Run extends StatsStreak {
  readonly monday: number
}

/** The run after `viewing`, which is in `run`'s week or starts another. */
const extend = (run: Run | null, { date }: Viewing): Run => {
  const monday = mondayOf(date)
  if (run !== null && run.monday === monday) return { ...run, end: date }
  if (run !== null && followsWeek(run.monday, monday))
    return { ...run, weeks: run.weeks + 1, end: date, monday }
  return { weeks: 1, start: date, end: date, monday }
}

const streak = (viewings: ReadonlyArray<Viewing>): StatsStreak | null => {
  let run: Run | null = null
  let best: Run | null = null
  for (const viewing of viewings) {
    run = extend(run, viewing)
    if (best === null || run.weeks > best.weeks || run.start === best.start)
      best = run
  }
  return best === null
    ? null
    : { weeks: best.weeks, start: best.start, end: best.end }
}

const released = (db: Connection, set: FilmSet) =>
  set.year === null
    ? Effect.succeed(null)
    : Effect.map(db.get(RELEASED, asJson(set.films), set.year), (row) => ({
        inYear: row === undefined ? 0 : num(row, 'no_ano'),
        earlier: row === undefined ? 0 : num(row, 'antes'),
      }))

/** Every year she has an Assistida in, the oldest first: the year tabs. */
const viewingYears = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<ReadonlyArray<number>, SqliteError> =>
  Effect.map(
    db.all(YEARS, set.person, set.audience === 'public' ? 1 : 0),
    (rows) => rows.map((row) => num(row, 'ano')),
  )

/** Each key's films, once each, at her latest watch day there, the most
 * recent first (ties by title): every film behind the bar, none cut. */
const grouped = (
  viewings: ReadonlyArray<Viewing>,
  keyOf: (viewing: Viewing) => string,
  films: ReadonlyMap<string, StatsFilm>,
): Record<string, ReadonlyArray<StatsFilm>> => {
  const groups = new Map<string, Map<string, string>>()
  for (const viewing of viewings) {
    const key = keyOf(viewing)
    const latest = groups.get(key) ?? new Map<string, string>()
    const date = latest.get(viewing.film)
    if (date === undefined || viewing.date > date)
      latest.set(viewing.film, viewing.date)
    groups.set(key, latest)
  }
  return Object.fromEntries(
    [...groups].map(([key, latest]) => [
      key,
      [...latest]
        .flatMap(([id, date]) => {
          const film = films.get(id)
          return film === undefined ? [] : [{ film, date }]
        })
        .toSorted(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            (a.film.title ?? '').localeCompare(b.film.title ?? '', 'pt-BR'),
        )
        .map(({ film }) => film),
    ]),
  )
}

const titles = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsCalendarTitles, SqliteError> => {
  const { viewings } = set
  if (viewings.length === 0)
    return Effect.succeed({ years: {}, months: {}, weekdays: [] })
  return Effect.map(filmRows(db, set), (rows) => {
    const films = new Map(
      rows.map((row) => {
        const film = statsFilm(row)
        return [film.filmId, film] as const
      }),
    )
    const days = grouped(viewings, (v) => String(weekday(v.date)), films)
    return {
      years: grouped(viewings, (v) => v.date.slice(0, 4), films),
      months: grouped(viewings, (v) => v.date.slice(0, 7), films),
      weekdays: Array.from({ length: 7 }, (_, day) => days[day] ?? []),
    }
  })
}

export const calendar = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsCalendar, SqliteError> =>
  Effect.gen(function* () {
    const { viewings } = set
    const repeats = viewings.filter((v) => v.repeat).length
    const days = [...tally(viewings.map((v) => v.date))]
    return {
      months: months(set),
      weeks: weeks(viewings),
      weekdays: weekdays(viewings),
      days: days.map(([date, n]) => ({ date, viewings: n })),
      busyDays: days.filter(([, n]) => n >= 2).length,
      streak: streak(viewings),
      repeats: { first: viewings.length - repeats, repeats },
      released: yield* released(db, set),
      years: yield* viewingYears(db, set),
      titles: yield* titles(db, set),
    }
  })
