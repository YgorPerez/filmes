import type { Weights } from '../runtime/EngineError.ts'

// What a reason about a Pessoa's taste weighs in the utility (#3828, ADR 0023): `[measured]` of `weights.toml`,
// fitted on MovieLens users and read from the reason's own numbers, never from its Força. What she says, her lists
// and what comes from the TMDB keep a hand-set weight times the Força's multiplier.

type Measured = Weights['measured']

/** What a Nota is worth, from 0 to 1, by its percentile on her scale: the
 * line through the points of `rating_worth`, the first one's worth below it
 * and the last one's above it. */
export const ratingWorth = (
  { rating_worth }: Measured,
  percentile: number,
): number => {
  let before: readonly [number, number] | null = null
  for (const point of rating_worth) {
    const [p, worth] = point
    if (percentile <= p) {
      if (before === null) return worth
      const share = (percentile - before[0]) / (p - before[0])
      return before[1] + share * (worth - before[1])
    }
    before = point
  }
  return before === null ? 0 : before[1]
}

/** What the actor of a link takes from its weight: less outside the first
 * credits, and less when the titles share no genre. */
export const castFactor = (
  measured: Measured,
  supporting: boolean,
  sharesGenre: boolean,
): number =>
  (supporting ? measured.cast.supporting : 1) *
  (sharesGenre ? 1 : measured.cast.other_genre)

/** What her group of `high` Notas altas on one elo weighs of the link's
 * `group`: more with each one, and never all of it. */
export const groupShare = (measured: Measured, high: number): number =>
  high / (high + measured.group_half)

/** What the MovieLens neighbourhood weighs by its lift: nothing at 1, whole
 * from `lift_full` on. */
export const liftShare = (measured: Measured, lift: number): number =>
  Math.max(0, Math.min(1, (lift - 1) / (measured.neighbors.lift_full - 1)))

/** How sure the taste neighbours are of a film: more with each one who
 * rated it, and less the more they differ. */
export const tasteShare = (
  measured: Measured,
  raters: number,
  spread: number,
): number => {
  const { raters_half, spread_zero } = measured.taste_neighbors
  return (
    (raters / (raters + raters_half)) * Math.max(0, 1 - spread / spread_zero)
  )
}
