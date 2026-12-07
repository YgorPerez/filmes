import { cx } from './cx'

// Skeletons (#986): a screen that waits shows its own shape in the sunken
// tone, never a spinner. Each piece that loads has its skeleton beside it,
// the same size, so nothing jumps when the content lands. The tone breathes
// slowly; with reduced motion it holds still. The block is hidden from
// screen readers: whoever waits says so once, in words (`aria-busy` and a
// line for the reader).

export function Skeleton({
  className,
  width,
}: {
  className?: string
  /** A width that is data (one per line of text), not a design choice. */
  width?: string
}) {
  return (
    <span
      aria-hidden="true"
      style={width === undefined ? undefined : { width }}
      className={cx(
        'block animate-pulse-soft rounded-xs bg-sunken motion-reduce:animate-none',
        className,
      )}
    />
  )
}

/** A line of text: the given width, the height of its type. */
export function SkeletonText({
  width,
  className,
}: {
  width: string
  className?: string
}) {
  return (
    <Skeleton width={width} className={cx('my-[0.3em] h-[0.9em]', className)} />
  )
}
