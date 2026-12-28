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
  name,
  ...props
}: RowProps & {
  deferDrag?: boolean
  /** How it draws its name, when it is more than the words. */
  name?: (title: string) => ReactNode
}) {
  const id = useId()
  return (
    <CinemaRow
      {...props}
      frame={(content) => (
        <section aria-labelledby={id} className="font-ui">
          <Carousel name={props.title} deferDrag={deferDrag}>
            <div className="flex flex-col gap-group">{content}</div>
          </Carousel>
        </section>
      )}
      heading={(title, aside) => (
        <div className="flex items-center justify-between gap-3">
          <h2 id={id} className="text-title-m text-fg">
            {name ? name(title) : title}
          </h2>
          {/* 44px targets over the 24px of the title, so the row stands as
              far from the one above with them or without. */}
          <div className="-my-2.5 flex items-center gap-1">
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
