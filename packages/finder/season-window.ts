import type { EpisodeRange } from './episode-ranges.ts'

// Which cards of a Temporada the page has: 20 at first in a long one (#3474), more as she scrolls, past the end of a
// Faixa de episódios into the next, and never far more than three of them, so that a Temporada of 1,180 stays light
// however long she scrolls. One without ranges has every card. Places are indexes in the Temporada, ends exclusive.
// The site draws them so many at a time (`end`); the app's list draws only the ones in sight, so there the cards go
// from `first` to `limitOf` at once (#3475).

/** How many cards of a long season are drawn at first, and each time she nears
 * their end. */
const DRAWN = 20

/** How many ranges in a row the list goes through on its own. */
const IN_A_ROW = 3

export type SeasonWindow = {
  /** Where the list opened; the ones before it are folded. */
  readonly from: number
  /** The cards drawn. */
  readonly first: number
  readonly end: number
}

type Season = {
  length: number
  /** None with 100 Episódios or fewer. */
  ranges: readonly EpisodeRange[]
  /** The place of the Episódio playing, -1 with none here. */
  playing: number
}

const rangeOf = ({ ranges }: Season, place: number) =>
  ranges.findIndex(({ start, end }) => place >= start && place < end)

/** Where a list that starts at `first` stops growing. */
export const limitOf = (season: Season, first: number) =>
  season.ranges[rangeOf(season, first) + IN_A_ROW - 1]?.end ?? season.length

/** The cards from `first` on, at least to `end`. */
function drawn(season: Season, from: number, first: number, end: number) {
  const limit = limitOf(season, first)
  return {
    from,
    first,
    end: season.ranges.length === 0 ? limit : Math.min(end, limit),
  }
}

export const openAt = (season: Season, place: number): SeasonWindow =>
  drawn(season, place, place, place + DRAWN)

export const grow = (season: Season, { from, first, end }: SeasonWindow) =>
  drawn(season, from, first, end + DRAWN)

const has = ({ first, end }: SeasonWindow, place: number) =>
  place >= first && place < end

/** `next`, with the one playing in it if she had it in `before`. */
function keeping(season: Season, before: SeasonWindow, next: SeasonWindow) {
  const { playing } = season
  return has(before, playing) && playing >= next.end
    ? { ...next, end: playing + 1 }
    : next
}

/** Where the cards before the first start: at its range's, or the one before
 * it. */
export const earlierFrom = (season: Season, { first }: SeasonWindow) =>
  season.ranges[rangeOf(season, first - 1)]?.start ?? 0

/** The cards before the first come too. */
export function openEarlier(season: Season, window: SeasonWindow) {
  const first = earlierFrom(season, window)
  return keeping(
    season,
    window,
    drawn(season, window.from, first, first + DRAWN),
  )
}

/** They are folded again. */
export const foldEarlier = (season: Season, window: SeasonWindow) =>
  keeping(season, window, openAt(season, window.from))

/** Another Episódio plays: the list has it, as it is, a little longer, or
 * open anew at it. */
export function reach(season: Season, window: SeasonWindow): SeasonWindow {
  const { playing } = season
  const longer = grow(season, window)
  if (!has(longer, playing)) return openAt(season, playing)
  return {
    from: Math.min(window.from, playing),
    first: window.first,
    end: Math.max(window.end, playing + 1),
  }
}
