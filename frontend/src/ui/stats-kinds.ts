import type { PersonStats, StatsShows } from '@filmes/engine'

// What the Estatísticas count (#629, map #586): whether a period has a Série
// de TV, and the years its tabs offer.

/** Whether she has anything to show: a show or an episode in the period. */
export const hasShows = (shows: StatsShows) =>
  shows.shows > 0 || shows.episodes > 0

/** The year tabs: her years with a film or an episode (#629). */
export const tabYears = (stats: Pick<PersonStats, 'calendar' | 'shows'>) =>
  [
    ...new Set([
      ...stats.calendar.years,
      ...stats.shows.years.map((y) => y.year),
    ]),
  ].toSorted((a, b) => a - b)
