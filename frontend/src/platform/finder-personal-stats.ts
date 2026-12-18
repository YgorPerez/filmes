// The Estatísticas of the Entrada pessoal (#2113, map #2090): `/api/pessoal/estatisticas?ano=` runs the engine's
// `personStats` as the token's Conta, for her own Pessoa, as her `/estatisticas` does, and answers the compact part
// the phone shows (`PersonalStats`). The web's page keeps the rest.

import { personStats, type Engine, type PersonStats } from '@filmes/engine'
import {
  PROGRESS,
  type PersonalProgressGroup,
  type PersonalProgressRow,
  type PersonalRank,
  type PersonalStats,
} from '@filmes/finder/personal-stats'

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

/** A group's rows with a film seen: the first five, and how many more. */
function groupOf(rows: PersonalProgressRow[]): PersonalProgressGroup {
  const seen = rows.filter((row) => row.seen > 0)
  return { rows: seen.slice(0, TOP), more: Math.max(0, seen.length - TOP) }
}

type Progress = PersonStats['progress']

/** The curated lists, then the IMDb's top rated, as the site's "Listas". */
const listRows = ({ lists, topRated }: Progress): PersonalProgressRow[] => [
  ...lists.map(({ label, seen, total }) => ({
    label: PROGRESS.listName(label),
    seen,
    total,
    note: null,
  })),
  ...(topRated.total > 0
    ? [
        {
          label: PROGRESS.topRated(topRated.total),
          seen: topRated.seen,
          total: topRated.total,
          note: null,
        },
      ]
    : []),
]

const sentence = (label: string) =>
  label.charAt(0).toUpperCase() + label.slice(1)

/** The Séries de filmes complete, then those missing one film. */
const seriesRows = ({ series }: Progress): PersonalProgressRow[] => [
  ...series.complete.map(({ label, seen, total }) => ({
    label: sentence(label),
    seen,
    total,
    note: PROGRESS.complete,
  })),
  ...series.almostComplete.map(({ label, seen, total, missing }) => ({
    label: sentence(label),
    seen,
    total,
    note: PROGRESS.missing(missing.title, missing.year),
  })),
]

/** The site's Progresso, in short (#2180): her Listas name no owner, a followed one's names hers. */
function progressOf(
  progress: Progress,
  person: string,
): PersonalStats['progress'] {
  const { watchlist } = progress
  return {
    lists: groupOf(listRows(progress)),
    awards: groupOf(
      progress.awards.map(({ label, seen, total }) => ({
        label,
        seen,
        total,
        note: null,
      })),
    ),
    series: groupOf(seriesRows(progress)),
    filmLists: groupOf(
      progress.filmLists.map((list) => ({
        label: list.title,
        seen: list.seen,
        total: list.total,
        note: list.owner === person ? null : PROGRESS.by(list.ownerName),
      })),
    ),
    watchlist:
      watchlist.listed > 0
        ? {
            current: watchlist.current,
            listed: watchlist.listed,
            seen: watchlist.seen,
          }
        : null,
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
      languages: ranks(stats.languages.mostWatched),
      directors: ranks(stats.crew.directors.mostWatched),
      cast: ranks(stats.crew.cast.mostWatched),
      themes: ranks(stats.themes.tags.mostWatched),
      moods: ranks(stats.themes.moods.mostWatched),
    },
    shows: {
      shows: stats.shows.shows,
      episodes: stats.shows.episodes,
      minutes: stats.shows.minutes,
      finished: stats.shows.finished.length,
    },
    progress: progressOf(stats.progress, stats.person),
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
