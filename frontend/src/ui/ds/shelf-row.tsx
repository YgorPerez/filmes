import { CinemaRow, type RowProps } from '@filmes/finder/posters'
import { useId, type ReactNode } from 'react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '../shadcn/carousel'

// Keep shadcn's scroll, drag and keyboard behavior in the web adapter.
export function ShelfRow({
  deferDrag,
  ...props
}: RowProps & { deferDrag?: boolean }) {
  const id = useId()
  return (
    <CinemaRow
      {...props}
      frame={(content) => (
        <section aria-labelledby={id} className="font-ui">
          <Carousel deferDrag={deferDrag}>
            <div className="flex flex-col gap-3">{content}</div>
          </Carousel>
        </section>
      )}
      heading={(title, aside) => (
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
      )}
      track={(cards) => (
        <CarouselContent variant="shelf">{cards}</CarouselContent>
      )}
    />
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
