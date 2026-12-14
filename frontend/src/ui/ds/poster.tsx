import { tmdbSrcSet } from '../tmdb-src-set'
import { coverWordStyle } from './cover-title'
import { cx } from './cx'

// A film's poster (#986), 2:3, the product's image. The box is reserved
// before the image arrives, so nothing jumps. A film without a poster is
// not a hole: its title, set condensed on the sunken tone from the top,
// the way a cinema's board writes a title it has no art for; the size and
// margin shrink with the box and its longest word (`cover-title`), so a
// long word fits or breaks with a hyphen, never cut at the edge (#1462).

export function Poster({
  src,
  title,
  sizes,
  priority = false,
  className,
}: {
  src?: string | null
  title: string
  /** The `sizes` of the slot, so the browser picks the right file. */
  sizes?: string
  priority?: boolean
  className?: string
}) {
  const srcSet = src && sizes ? tmdbSrcSet(src, 'poster') : undefined
  return (
    <div
      className={cx(
        'relative aspect-[2/3] overflow-hidden rounded-md bg-sunken',
        className,
      )}
    >
      {src ? (
        <img
          src={src}
          alt=""
          srcSet={srcSet}
          sizes={srcSet ? sizes : undefined}
          width={342}
          height={513}
          decoding="async"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          className="size-full object-cover"
        />
      ) : (
        // The title beside the poster already names the film: the reader
        // hears it once.
        <div aria-hidden="true" lang="pt-BR" className="@container size-full">
          <span
            className="cover-title line-clamp-3 text-fg font-stretch-condensed"
            style={coverWordStyle(title)}
          >
            {title}
          </span>
        </div>
      )}
    </div>
  )
}
