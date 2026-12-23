import type { ComponentPropsWithRef } from 'react'

/** The TMDB widths each kind is offered at, narrowest first. A poster
 * goes up to w780 for the vote card, which fills a phone; a tile only
 * ever picks one of the small ones. */
const WIDTHS = {
  poster: [92, 154, 185, 342, 500, 780],
  backdrop: [780, 1280],
} as const

type TmdbImageKind = keyof typeof WIDTHS

const SIZED = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/.+)$/

/** The `srcset` of a TMDB URL at each width of its kind; `undefined` for
 * a URL that is not TMDB's, which is left as it is. */
function tmdbSrcSet(src: string, kind: TmdbImageKind) {
  const match = SIZED.exec(src)
  if (match === null) return undefined
  const [, base, file] = match
  return WIDTHS[kind].map((w) => `${base}w${w}${file} ${w}w`).join(', ')
}

// A TMDB image sized for the screen (#897): the engine hands one URL at some width (`…/t/p/w185/abc.jpg`) and the
// page asks the CDN for the width the slot needs, through `srcset` and `sizes`.

/** The intrinsic box of each kind, so the slot is reserved before the
 * image arrives: 2:3 for a poster, 16:9 for a backdrop. */
const BOX = {
  poster: { width: 342, height: 513 },
  backdrop: { width: 1280, height: 720 },
} as const

/** How the image loads: `priority` is the first poster the screen shows
 * (eager, `fetchpriority="high"`), `eager` another one above the fold and
 * `lazy` one below it. */
export type ImageLoad = 'priority' | 'eager' | 'lazy'

/** A poster or backdrop from TMDB, with `srcset`, the `sizes` of its slot,
 * the intrinsic `width` and `height`. */
export function TmdbImage({
  src,
  kind,
  sizes,
  load = 'lazy',
  wide,
  ...rest
}: Omit<
  ComponentPropsWithRef<'img'>,
  'src' | 'srcSet' | 'sizes' | 'width' | 'height' | 'loading'
> & {
  src: string
  kind: TmdbImageKind
  /** The slot's width, as the `sizes` attribute (`"(min-width: 560px)
   * 180px, 112px"`). */
  sizes?: string
  load?: ImageLoad
  /** A backdrop that takes its place from 600px, where only it loads. */
  wide?: string | null
}) {
  const srcSet = sizes ? tmdbSrcSet(src, kind) : undefined
  const img = (
    <img
      {...rest}
      src={src}
      srcSet={srcSet}
      sizes={srcSet === undefined ? undefined : sizes}
      {...BOX[kind]}
      // The first picture paints with the page, not a frame after it.
      decoding={load === 'priority' ? 'sync' : 'async'}
      loading={load === 'lazy' ? 'lazy' : 'eager'}
      fetchPriority={load === 'priority' ? 'high' : rest.fetchPriority}
    />
  )
  if (!wide) return img
  return (
    <picture>
      <source
        media="(min-width: 600px)"
        srcSet={tmdbSrcSet(wide, 'backdrop') ?? wide}
        sizes="100vw"
      />
      {img}
    </picture>
  )
}
