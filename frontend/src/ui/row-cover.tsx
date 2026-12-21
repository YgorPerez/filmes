import { useState } from 'react'
import { TmdbImage } from './ds/tmdb-image'

/** The film's cover slot, the same size in every row so the titles line
 * up: the poster, or the sunken tone when there is none or it fails to
 * load (never the broken-image glyph). An image that failed before the
 * page hydrated is caught when it mounts. */
export function RowCover({
  src,
  large = false,
}: {
  src: string | null
  /** The counted Sessão's one film (#1459): 56px, not a row's 36px. */
  large?: boolean
}) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span
      aria-hidden="true"
      className={`aspect-[2/3] shrink-0 overflow-hidden rounded-xs bg-sunken ${large ? 'w-14' : 'w-9'}`}
    >
      {src !== null && failed !== src && (
        <TmdbImage
          src={src}
          kind="poster"
          sizes={large ? '56px' : '36px'}
          load="lazy"
          alt=""
          onError={() => setFailed(src)}
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailed(src)
          }}
          className="size-full object-cover"
        />
      )}
    </span>
  )
}
