import { useEffect, useRef, useState } from 'react'
import { TapeCase } from './tape-case'
import { TmdbImage, type ImageLoad } from './tmdb-image'

/** A film's tape: the poster or, without one (or when it fails to load),
 * the title on the cover (the Cartaz's rule; a `small` tape, too narrow
 * for it, is only the sunken tone, #1035). The poster is decorative: the title
 * is always written beside it. `sizes` is the tape's width on the page,
 * for the poster's `srcset`. */
export function FilmCover({
  poster,
  title,
  sizes,
  load = 'lazy',
  small = false,
  className = '',
}: {
  poster: string | null
  title: string
  sizes: string
  load?: ImageLoad
  small?: boolean
  className?: string
}) {
  const [broken, setBroken] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  // A poster that failed before hydration fired no onError React saw.
  useEffect(() => {
    const img = image.current
    if (img?.complete && img.naturalWidth === 0) setBroken(true)
  }, [])
  return (
    <TapeCase
      className={className}
      cover={
        poster && !broken ? (
          <TmdbImage
            ref={image}
            src={poster}
            kind="poster"
            sizes={sizes}
            load={load}
            alt=""
            onError={() => setBroken(true)}
            className="absolute inset-0 size-full object-cover"
          />
        ) : small ? null : (
          <span aria-hidden="true" className="line-clamp-4">
            {title}
          </span>
        )
      }
    />
  )
}
