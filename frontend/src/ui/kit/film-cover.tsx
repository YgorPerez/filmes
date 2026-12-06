import { useEffect, useRef, useState } from 'react'
import { TapeCase } from './tape-case'

/** The first letter or digit of a title, for a tape too small for it. */
const initialOf = (title: string) =>
  /[\p{L}\p{N}]/u.exec(title)?.[0]?.toLocaleUpperCase('pt-BR') ?? ''

/** A film's tape: the poster or, without one (or when it fails to load),
 * the title on the cover (the Cartaz's rule; a `small` tape, too narrow
 * for it, gets the title's initial). The poster is decorative: the title
 * is always written beside it. */
export function FilmCover({
  poster,
  title,
  eager = false,
  small = false,
  className = '',
}: {
  poster: string | null
  title: string
  eager?: boolean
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
          <img
            ref={image}
            src={poster}
            alt=""
            loading={eager ? 'eager' : 'lazy'}
            onError={() => setBroken(true)}
            className="absolute inset-0 size-full object-cover"
          />
        ) : small ? (
          <span aria-hidden="true" className="text-title">
            {initialOf(title)}
          </span>
        ) : (
          <span aria-hidden="true">{title}</span>
        )
      }
    />
  )
}
