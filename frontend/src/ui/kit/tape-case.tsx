import { useState, type ReactNode } from 'react'
import { coverWordStyle } from '../ds/cover-title'
import { TmdbImage, type ImageLoad } from './tmdb-image'

// A film's cover in the Sala de cinema (#1035): the 2:3 poster on the
// sunken tone, as `ds/poster.tsx` draws it, with no black case around it.
// Without a poster, the title sits at the top, condensed, the way a
// cinema's board writes a title it has no art for, in a size and margin
// that shrink with the cover (`cover-title`), so a long word wraps whole
// and never runs off the edge (#1105), down to a narrow row's tape, never
// a lone initial (#1225). The cover is a size container:
// the width comes from `className` or the parent, never from the title.

export function TapeCase({
  cover,
  small = false,
  className = '',
}: {
  /** The poster or, without one, the title on `surface-2`. */
  cover: ReactNode
  /** A narrow tape (80px, the queue's): the title in label size, with
   * less margin, so it still fits on the cover (#274). */
  small?: boolean
  className?: string
}) {
  return (
    <div
      className={`@container relative flex shrink-0 flex-col self-start ${className}`}
    >
      <div
        lang="pt-BR"
        className={`relative flex aspect-[2/3] min-h-min flex-col justify-start overflow-hidden rounded-md bg-sunken font-ui text-fg font-stretch-condensed ${small ? 'p-1 text-overline' : 'cover-title'}`}
      >
        {cover}
      </div>
    </div>
  )
}

/** The poster on the cover, or the title when there is none or it fails
 * to load (#274): a TMDB 404 shows the title cover DESIGN.md asks for,
 * never the broken-image glyph. An image that failed before the page
 * hydrated is caught when it mounts. */
export function PosterCover({
  src,
  title,
  alt,
  fallback,
  sizes,
  load = 'eager',
}: {
  src: string | null
  title: string
  alt: string
  /** What a small case shows instead of the title. */
  fallback?: ReactNode
  /** The case's width on the page, for the poster's `srcset`. */
  sizes: string
  load?: ImageLoad
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const spine = fallback ?? (
    <span
      aria-hidden="true"
      className="cover-fit line-clamp-3"
      style={coverWordStyle(title)}
    >
      {title}
    </span>
  )
  if (src === null || failed === src) return spine
  // The title under the poster: while it loads, or broken before the
  // error is heard, the cover says the title, never a blank (#968).
  return (
    <>
      {spine}
      <TmdbImage
        src={src}
        kind="poster"
        sizes={sizes}
        load={load}
        alt={alt}
        onError={() => setFailed(src)}
        ref={(img) => {
          if (img?.complete && img.naturalWidth === 0) setFailed(src)
        }}
        className="absolute inset-0 size-full object-cover"
      />
    </>
  )
}
