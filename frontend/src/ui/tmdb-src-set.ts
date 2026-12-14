/** The TMDB widths each kind is offered at, narrowest first. A poster
 * goes up to w780 for the vote card, which fills a phone; a tile only
 * ever picks one of the small ones. */
const WIDTHS = {
  poster: [92, 154, 185, 342, 500, 780],
  backdrop: [780, 1280],
} as const

export type TmdbImageKind = keyof typeof WIDTHS

const SIZED = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/.+)$/

/** The `srcset` of a TMDB URL at each width of its kind; `undefined` for
 * a URL that is not TMDB's, which is left as it is. */
export function tmdbSrcSet(src: string, kind: TmdbImageKind) {
  const match = SIZED.exec(src)
  if (match === null) return undefined
  const [, base, file] = match
  return WIDTHS[kind].map((w) => `${base}w${w}${file} ${w}w`).join(', ')
}
