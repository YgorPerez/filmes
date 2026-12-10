import { useId, type FocusEvent, type ReactNode } from 'react'
import { PosterCardSkeleton } from './poster-card'
import { Skeleton } from './skeleton'

// A shelf (#992): a titled row of poster cards that scrolls sideways (a
// swipe, the wheel, or Tab through its links), three and a bit on a
// phone so the cut card says there is more. It bleeds to the screen's
// edge and snaps at the gutter. `children` are the cards, one `<li>` each
// (`ShelfItem`). A card that takes the focus scrolls the row just enough
// to show it whole (#1290): the browser's own scroll can leave it half
// past the column's edge, where the page clips the bleed.

/** Brings the focused card's slot fully into the row, sideways only. */
function showFocused(event: FocusEvent<HTMLUListElement>) {
  const slot = (event.target as Element).closest('li')
  slot?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
}

export function ShelfRow({
  title,
  aside,
  children,
}: {
  title: string
  /** Beside the title: "Ver todos". */
  aside?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 font-ui">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-title-m text-fg">
          {title}
        </h2>
        {aside}
      </div>
      <ul
        onFocus={showFocused}
        className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]"
      >
        {children}
      </ul>
    </section>
  )
}

/** One card's slot on the shelf: a fixed width, snapping at the start.
 * `relative`, so nothing absolute in a card escapes the row's clip and
 * widens the page (#1279). */
export function ShelfItem({ children }: { children: ReactNode }) {
  return (
    <li className="relative w-[7.25rem] shrink-0 snap-start min-[600px]:w-36">
      {children}
    </li>
  )
}

/** A shelf while it loads: its title's bar and a row of card skeletons. */
export function ShelfRowSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <Skeleton className="h-6 w-2/5" />
      <div className="-mx-4 flex gap-3 overflow-hidden px-4">
        {[0, 1, 2, 3].map((n) => (
          <PosterCardSkeleton
            key={n}
            className="w-[7.25rem] shrink-0 min-[600px]:w-36"
          />
        ))}
      </div>
    </div>
  )
}
