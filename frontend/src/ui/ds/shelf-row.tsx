import { CinemaRow, type RowProps } from '@filmes/finder/posters'
import { useId, type ReactNode } from 'react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '../shadcn/carousel'
import { AppLink } from './button'
import { Icon } from './icons'

// Keep shadcn's scroll, drag and keyboard behavior in the web adapter.
export function ShelfRow({
  deferDrag,
  href,
  ...props
}: RowProps & {
  deferDrag?: boolean
  /** What the row's name opens, when it opens something. */
  href?: string
}) {
  const id = useId()
  return (
    <CinemaRow
      {...props}
      frame={(content) => (
        <section aria-labelledby={id} className="font-ui">
          <Carousel deferDrag={deferDrag}>
            <div className="flex flex-col gap-group">{content}</div>
          </Carousel>
        </section>
      )}
      heading={(title, aside) => (
        <div className="flex items-center justify-between gap-3">
          <h2 id={id} className="text-title-m text-fg">
            {href ? (
              // 44px to tap, over the 24px of the title.
              <AppLink
                href={href}
                className="-my-2.5 inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline"
              >
                {title}
                <Icon name="chevronRight" size={20} />
              </AppLink>
            ) : (
              title
            )}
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
