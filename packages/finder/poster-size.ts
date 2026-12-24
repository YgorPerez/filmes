// How big Explorar's posters are (#2942, map #2937 D13 and D14): one choice
// of three kept on each device, the same on the site, the phone and the TV.
// It is a size and not a number, so a phone on its side or a window made
// wider keeps the choice in the columns that fit there. Client-safe.

/** From the biggest posters to the smallest. */
export const POSTER_SIZES = ['large', 'medium', 'small'] as const
export type PosterSize = (typeof POSTER_SIZES)[number]

export const DEFAULT_POSTER_SIZE: PosterSize = 'medium'

/** What a device kept; anything else reads as the default. */
export const posterSizeOf = (kept: unknown): PosterSize =>
  POSTER_SIZES.find((size) => size === kept) ?? DEFAULT_POSTER_SIZE

/** The room the grid has: a phone, a tablet or the TV beside its rail, a
 * small desktop or the whole TV, and the site's two wider desktops (#2962). */
export type PosterRoom = 'phone' | 'middle' | 'wide' | 'wider' | 'widest'

/** The posters of a line in each room. */
export const POSTER_COLUMNS: Readonly<
  Record<PosterRoom, Readonly<Record<PosterSize, number>>>
> = {
  phone: { large: 2, medium: 3, small: 4 },
  middle: { large: 3, medium: 4, small: 5 },
  wide: { large: 4, medium: 5, small: 6 },
  wider: { large: 5, medium: 6, small: 7 },
  widest: { large: 6, medium: 7, small: 8 },
}

/** Four to a line on a phone leave a title no room: posters alone. */
export const postersOnly = (room: PosterRoom, size: PosterSize) =>
  room === 'phone' && size === 'small'

/** A room's choices, each named by the posters it puts in a line. */
export const posterChoices = (room: PosterRoom) =>
  POSTER_SIZES.map((size) => ({
    value: size,
    label: String(POSTER_COLUMNS[room][size]),
  }))
