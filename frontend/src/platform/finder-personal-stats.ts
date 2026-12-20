// Estatísticas for the signed-in phone and the TV's active profile (#2367).
import {
  groupStats,
  compareStats,
  readVisiblePeople,
  personStats,
  type Engine,
  type GroupStats,
  type PersonStats,
} from '@filmes/engine'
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
export function personalStatsOf(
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
      languages: ranks(stats.languages.mostWatched),
      tags: ranks(stats.themes.tags.mostWatched),
      moods: ranks(stats.themes.moods.mostWatched),
      writers: ranks(stats.crew.writers.mostWatched),
      cinematographers: ranks(stats.crew.cinematographers.mostWatched),
      producers: ranks(stats.crew.producers.mostWatched),
      composers: ranks(stats.crew.composers.mostWatched),
      studios: ranks(stats.crew.studios.mostWatched),
    },
    shows: {
      shows: stats.shows.shows,
      episodes: stats.shows.episodes,
      minutes: stats.shows.minutes,
      finished: stats.shows.finished.length,
      started: stats.shows.started,
      withoutDuration: stats.shows.withoutDuration,
      mostWatched: stats.shows.mostWatched.map(({ title, episodes }) => ({
        title,
        episodes,
      })),
    },
  }
}

/** The `ano` of a stats read: null for all time, `undefined` when it cannot be a year. */
export function yearOf(url: URL): number | null | undefined {
  const year = url.searchParams.get('ano')
  if (year === null) return null
  return /^\d{4}$/.test(year) ? Number(year) : undefined
}

/** Called on the engine bound to the signed-in account. Validate the entire
 * selection before computing anyone's totals, including the comparison. */
export async function readPersonalStats(
  engine: Engine,
  self: string,
  year: number | null,
  selection: string | null,
  allowed?: ReadonlySet<string>,
): Promise<PersonalStats | 'unknown' | null> {
  const visible = await engine.run(readVisiblePeople)
  if (visible.exitCode !== 0) return null
  const people = visible.output
    .filter((p) => !allowed || allowed.has(p.slug))
    .map(({ slug, name }) => ({ slug, name }))
  const selected = [
    ...new Set(selection === null ? [self] : selection.split(',')),
  ]
  const names = new Map(people.map((p) => [p.slug, p.name]))
  if (selected.some((slug) => !names.has(slug))) return 'unknown'
  const period = year === null ? 'all' : { year }
  const pages = []
  for (const person of selected) {
    const result = await engine.run(personStats({ person, period }))
    if (result.exitCode !== 0) return null
    pages.push({
      ...personalStatsOf(result.output, year),
      name: names.get(person)!,
    })
  }
  const stats = comparedPages(pages, people, selected)
  if (!stats) return 'unknown'
  if (selected.length > 1) {
    const result = await engine.run(groupStats({ people: selected, period }))
    if (result.exitCode !== 0) return null
    stats.group = groupOf(result.output, names)
    if (year === null && selected.length === 2) {
      const pair = await engine.run(
        compareStats({ a: selected[0]!, b: selected[1]! }),
      )
      if (pair.exitCode !== 0) return null
      const { bothSeen, shared, agreement, minShared } = pair.output
      stats.comparison = { bothSeen, shared, agreement, minShared }
    }
  }
  return stats
}

function groupOf(
  group: GroupStats,
  names: ReadonlyMap<string, string>,
): PersonalStats['group'] {
  const {
    sessions,
    withFeedback,
    versionsPerSession,
    chosen,
    moods,
    constraints,
    mostSwapped,
    pickedBy,
  } = group
  return {
    sessions,
    withFeedback,
    versionsPerSession,
    chosen: chosen.map((c) => c.title ?? c.film),
    moods,
    constraints,
    mostSwapped: mostSwapped.map((c) => ({
      name: c.title ?? c.film,
      count: c.count,
    })),
    bets: group.bets.map(({ person, successes, failures }) => ({
      name: names.get(person)!,
      successes,
      failures,
    })),
    satisfaction: group.satisfaction.map(
      ({ session, date, people: participants }) => ({
        session,
        date,
        people: participants.map(({ person, satisfaction }) => ({
          name: names.get(person)!,
          satisfaction,
        })),
      }),
    ),
    pickedBy: pickedBy.map((c) => ({
      ...c,
      name: names.get(c.name) ?? 'Outro Presente',
    })),
  }
}

function comparedPages(
  pages: PersonalStats[],
  people: { slug: string; name: string }[],
  selected: string[],
): PersonalStats | null {
  const [first, ...others] = pages
  if (!first) return null
  const stats: PersonalStats = {
    ...first,
    people,
    selected,
    others,
    years: [...new Set(pages.flatMap((p) => p.years))].sort((a, b) => a - b),
  }
  return stats
}
