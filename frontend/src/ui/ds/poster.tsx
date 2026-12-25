import { PosterArt } from '@filmes/finder/posters'
import { TmdbImage } from './tmdb-image'
import { coverWordStyle } from './nota'
import { cx } from './cx'
import { PlaybackBar } from './playback-bar'
import type { ReactNode } from 'react'

/** The title drawn in the picture's place. The title beside the poster already
 * names the film: the reader hears it once. */
function Lettering({ title }: { title: string }) {
  return (
    // No padding under the clamp: it would show the top of a fourth line.
    <div aria-hidden="true" lang="pt-BR" className="@container size-full">
      <span
        className="cover-title line-clamp-3 pb-0 text-fg font-stretch-condensed"
        style={coverWordStyle(title)}
      >
        {title}
      </span>
    </div>
  )
}

// Reserve 2:3 before loading. Condensed lettering scales with the longest word (#1462).
export function Poster({
  fraction,
  src,
  title,
  sizes,
  priority = false,
  frame,
  className,
}: {
  fraction?: number
  src?: string | null
  title: string
  /** The `sizes` of the slot, so the browser picks the right file. */
  sizes?: string
  priority?: boolean
  /** What goes around the picture, when there is one (the button that opens it). */
  frame?: (picture: ReactNode) => ReactNode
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
        image={(uri, fail) => {
          const picture = (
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
          )
          return frame ? frame(picture) : picture
        }}
        lettering={(title) => <Lettering title={title} />}
      />
      <PlaybackBar fraction={fraction} />
    </div>
  )
}
