import type { ComponentProps } from 'react'
import { cx } from './cx'
import { ShadcnSkeleton } from '../shadcn/skeleton'

// Skeletons (#986): a screen that waits shows its own shape in the sunken tone, never a spinner. Each piece that
// loads has its skeleton beside it, the same size, so nothing jumps when the content lands. The tone breathes slowly;
// with reduced motion it holds still. The block is hidden from screen readers: whoever waits says so once, in words
// (`aria-busy` and a line for the reader). It is shadcn's Skeleton (`shadcn/skeleton.tsx`).

export function Skeleton({
  className,
  width,
  shape,
  tone,
}: {
  className?: string
  /** A width that is data (one per line of text), not a design choice. */
  width?: string
} & Pick<ComponentProps<typeof ShadcnSkeleton>, 'shape' | 'tone'>) {
  return (
    <ShadcnSkeleton
      style={width === undefined ? undefined : { width }}
      shape={shape}
      tone={tone}
      className={className}
    />
  )
}

/** A line of text: the given width, the height of its type, which
 * `className` sets (`text-caption`) with the space around the line. */
export function SkeletonText({
  width,
  className,
}: {
  width: string
  className?: string
}) {
  return (
    <span className={cx('block', className)}>
      <ShadcnSkeleton style={{ width }} className="my-[0.3em] h-[0.9em]" />
    </span>
  )
}
