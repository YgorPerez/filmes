import { useId, type ReactNode } from 'react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '../shadcn/carousel'
import { PosterCardSkeleton } from './poster-card'
import { Skeleton } from './skeleton'

// A shelf (#992): a titled row of poster cards that scrolls sideways,
// three and a bit on a phone so the cut card says there is more. It bleeds
// to the screen's edge and snaps at the gutter. `children` are the cards,
// one `<li>` each (`ShelfItem`). On shadcn's Carousel (#1337): a finger
// keeps the browser's scroll; a mouse drags the row, pages it with the
// arrows beside the title and the arrow keys, and Tab to a card shows it
// whole (#1290).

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
    <section aria-labelledby={id} className="font-ui">
      <Carousel>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id={id} className="text-title-m text-fg">
              {title}
            </h2>
            <div className="flex items-center gap-1">
              {aside}
              <CarouselPrevious />
              <CarouselNext />
            </div>
          </div>
          <CarouselContent variant="shelf">{children}</CarouselContent>
        </div>
      </Carousel>
    </section>
  )
}

/** One card's slot on the shelf: a fixed width, snapping at the start. */
export function ShelfItem({ children }: { children: ReactNode }) {
  return (
    <CarouselItem className="w-[7.25rem] min-[600px]:w-36">
      {children}
    </CarouselItem>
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
