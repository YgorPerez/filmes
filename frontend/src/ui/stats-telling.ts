import type { StatsRanking } from '@filmes/engine'

/** A ranking worth a list: one where some item has more than one film.
 * Every count at 1 says nothing about her (#1289). */
export const telling = (ranking: StatsRanking) =>
  ranking.mostWatched.some((item) => item.films > 1)
