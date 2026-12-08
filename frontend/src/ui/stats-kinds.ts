import type { StatsShows } from '@filmes/engine'

// What the Estatísticas count (#629, map #586): whether a period has a Série
// de TV. The years its tabs offer come from the engine (`tabs`, #1085),
// whatever the page counts.

/** Whether she has anything to show: a show or an episode in the period. */
export const hasShows = (shows: StatsShows) =>
  shows.shows > 0 || shows.episodes > 0
