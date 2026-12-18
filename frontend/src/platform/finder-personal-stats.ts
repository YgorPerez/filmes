// The Estatísticas of the Entrada pessoal (#2113, map #2090): `/api/pessoal/estatisticas?ano=` runs the engine's
// `personStats` as the token's Conta, for her own Pessoa, as her `/estatisticas` does, and answers the compact part
// the phone shows (`PersonalStats`). The web's page keeps the rest.

import { personStats, type Engine, type PersonStats } from '@filmes/engine'
import type { PersonalRank, PersonalStats } from '@filmes/finder/personal-stats'

/** How many items of each ranking the phone shows. */
const TOP = 5

type Ranked = {
  label: string
  films: number
  mean: number | null
}

const ranks = (items: ReadonlyArray<Ranked>): PersonalRank[] =>
  items.slice(0, TOP).map(({ label, films, mean }) => ({ label, films, mean }))

/** A year's months, or all time's months summed per year. */
function barsOf(
  calendar: PersonStats['calendar'],
  year: number | null,
): PersonalStats['calendar']['bars'] {
  if (year !== null)
    return calendar.months.map(({ month, viewings }) => ({
      key: month,
      viewings,
    }))
  const years = new Map<string, number>()
  for (const { month, viewings } of calendar.months)
    years.set(month.slice(0, 4), (years.get(month.slice(0, 4)) ?? 0) + viewings)
  return [...years].map(([key, viewings]) => ({ key, viewings }))
}

function calendarOf(
  calendar: PersonStats['calendar'],
  year: number | null,
): PersonalStats['calendar'] {
  return {
    streak: calendar.streak && { ...calendar.streak },
    busyDays: calendar.busyDays,
    first: calendar.repeats.first,
    repeats: calendar.repeats.repeats,
    released: calendar.released && { ...calendar.released },
    bars: barsOf(calendar, year),
  }
}

/** The phone's part of her stats. */
function personalStatsOf(
  stats: PersonStats,
  year: number | null,
): PersonalStats {
  return {
    year,
    years: [...stats.tabs.years],
    totals: { ...stats.totals },
    ratings: {
      count: stats.ratings.count,
      mean: stats.ratings.mean,
      buckets: stats.ratings.buckets.map((bucket) => bucket.count),
      showRatings: stats.ratings.showRatings,
    },
    calendar: calendarOf(stats.calendar, year),
    decades: stats.decades.map(({ decade, films, mean }) => ({
      decade,
      films,
      mean,
    })),
    rankings: {
      genres: ranks(stats.genres.mostWatched),
      countries: ranks(stats.countries.mostWatched),
      directors: ranks(stats.crew.directors.mostWatched),
      cast: ranks(stats.crew.cast.mostWatched),
    },
    shows: {
      shows: stats.shows.shows,
      episodes: stats.shows.episodes,
      minutes: stats.shows.minutes,
      finished: stats.shows.finished.length,
    },
  }
}

/** The `ano` of a stats read: null for all time, `undefined` when it cannot be a year. */
export function yearOf(url: URL): number | null | undefined {
  const year = url.searchParams.get('ano')
  if (year === null) return null
  return /^\d{4}$/.test(year) ? Number(year) : undefined
}

/** Her stats of `year` as she sees them, or null when the engine fails. */
export async function readPersonalStats(
  engine: Engine,
  { account, person }: { account: string; person: string },
  year: number | null,
): Promise<PersonalStats | null> {
  const done = await engine.run(
    personStats({ person, period: year === null ? 'all' : { year } }),
    { owner: person, account },
  )
  return done.exitCode === 0 ? personalStatsOf(done.output, year) : null
}
