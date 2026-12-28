import type { AgeRating } from '@filmes/finder/details-panel'

export const RATING_MS = 5000
export const RATING_TITLE = 'Classificação indicativa'
export const ratingWords = (rating: AgeRating) =>
  RATING_TITLE + ': ' + (rating === 'L' ? 'Livre' : rating + ' anos')

/** One per viewing, above the files. The TV page has a clock, the React player calls on changes. */
export function ratingAtStart() {
  let since: number | undefined
  let shown: number | undefined
  let over = false
  return (playing: boolean, clear: boolean) => {
    if (over) return false
    const now = performance.now()
    if (shown !== undefined) {
      over = !playing || !clear || now - shown >= RATING_MS
      return !over
    }
    if (!playing) return false
    since ??= now
    if (!clear || now - since >= 60_000) return false
    shown = now
    return true
  }
}
