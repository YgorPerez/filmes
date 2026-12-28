import { cx } from './cx'
import { Skeleton, SkeletonText } from './skeleton'

// `finder-card.tsx` while it loads.

/** The card while it loads: the same box, so the grid does not move. */
export function FinderCardSkeleton({
  className,
  caption = true,
}: {
  className?: string
  /** As the card's. */
  caption?: boolean
}) {
  return (
    <div aria-hidden="true" className={cx('flex flex-col gap-1.5', className)}>
      <Skeleton shape="md" className="aspect-[2/3]" />
      {caption && (
        <div className="flex flex-col gap-0.5">
          <SkeletonText width="85%" className="text-title-s" />
          <SkeletonText width="55%" className="text-caption" />
        </div>
      )}
    </div>
  )
}

/** A shelf while it loads: its title's bar and a row of card skeletons. */
export function ShelfRowSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-group">
      <Skeleton className="h-6 w-2/5" />
      <div className="-mx-gutter flex gap-group overflow-hidden px-gutter">
        {[0, 1, 2, 3].map((n) => (
          <FinderCardSkeleton
            key={n}
            className="w-[7.25rem] shrink-0 min-[600px]:w-36"
          />
        ))}
      </div>
    </div>
  )
}
