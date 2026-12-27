// The shape and the size of a person's portrait (#4525), on the three clients.

/** Taller than wide, by a fourth. */
export const PORTRAIT_RATIO = 4 / 5

/** TMDB's widths of a person's photo: the one the app has, and the next. */
const SMALL = 185
const LARGE = 421

const at = (photo: string, size: 'w185' | 'h632') =>
  photo.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)w185\//, `$1${size}/`)

/** The photo to ask for where a portrait takes `pixels` of width: the larger
 * one only where the small one would look soft. */
export const portraitPhoto = (photo: string, pixels: number) =>
  at(photo, pixels > SMALL * 1.5 ? 'h632' : 'w185')

/** Both, for the browser to choose; none for a photo that is not TMDB's. */
export const portraitSrcSet = (photo: string) =>
  at(photo, 'h632') === photo
    ? undefined
    : `${photo} ${SMALL}w, ${at(photo, 'h632')} ${LARGE}w`
