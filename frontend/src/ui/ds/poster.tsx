import { PosterArt } from '@filmes/finder/posters'
import { TmdbImage } from './tmdb-image'
import { coverWordStyle } from './nota'
import { cx } from './cx'

// Reserve 2:3 before loading. Condensed lettering scales with the longest word (#1462).
export function Poster({
  fraction,
  src,
  title,
  sizes,
  priority = false,
  className,
}: {
  fraction?: number
  src?: string | null
  title: string
  /** The `sizes` of the slot, so the browser picks the right file. */
  sizes?: string
  priority?: boolean
  className?: string
}) {
  return (
    <div
      className={cx(
        'relative aspect-[2/3] overflow-hidden rounded-md bg-sunken',
        className,
      )}
    >
      <PosterArt
        src={src}
        title={title}
        image={(uri, fail) => (
          <TmdbImage
            src={uri}
            onError={fail}
            alt=""
            kind="poster"
            sizes={sizes}
            load={priority ? 'priority' : 'lazy'}
            fetchPriority="auto"
            className="size-full object-cover"
          />
        )}
        lettering={(title) => (
          // The title beside the poster already names the film: the reader
          // hears it once. No padding under the clamp: it would show the top of a fourth line.
          <div aria-hidden="true" lang="pt-BR" className="@container size-full">
            <span
              className="cover-title line-clamp-3 pb-0 text-fg font-stretch-condensed"
              style={coverWordStyle(title)}
            >
              {title}
            </span>
          </div>
        )}
      />
      <PlaybackBar fraction={fraction} />
    </div>
  )
}

/** How far she got in the title, over the foot of its picture: `fraction` is the engine's (`playbackPositions`), only strictly
 * between 0 and 1; without it, no bar. */
export function PlaybackBar({ fraction }: { fraction?: number }) {
  if (fraction === undefined) return null
  return (
    <span className="absolute inset-x-0 bottom-0 h-1 bg-line">
      <span
        className="block h-full bg-brand"
        style={{ width: Math.min(99, fraction * 100) + '%' }}
      />
      <span className="sr-only">
        assistido {Math.min(99, Math.max(1, Math.round(fraction * 100)))}%
      </span>
    </span>
  )
}
