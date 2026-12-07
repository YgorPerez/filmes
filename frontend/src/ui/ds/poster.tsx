import { cx } from './cx'

// A film's poster (#986), 2:3, the product's image. The box is reserved
// before the image arrives, so nothing jumps. A film without a poster is
// not a hole: its title, set condensed on the sunken tone, the way a
// cinema's board writes a title it has no art for.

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
          sizes={sizes}
          width={342}
          height={513}
          decoding="async"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          className="size-full object-cover"
        />
      ) : (
        // The title is always written beside the poster too, so the one on
        // the cover is the picture's, like the image's empty `alt`.
        <div
          aria-hidden="true"
          className="flex size-full flex-col justify-end p-2.5"
        >
          <span className="line-clamp-4 text-poster-title text-fg font-stretch-condensed">
            {title}
          </span>
        </div>
      )}
    </div>
  )
}

/** A Nota on the 1 to 10 scale, as Brazil writes it ("8,3"). */
export function formatNota(n: number): string {
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
}
