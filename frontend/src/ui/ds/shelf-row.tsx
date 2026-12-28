import { CinemaRow, type RowProps } from '@filmes/finder/posters'
import { useId, type ReactNode } from 'react'
import { cx } from './cx'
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

/** A card off screen keeps its place and the browser neither lays it out nor
 * styles it: a sheet that opens makes Chrome style the whole page again, and
 * most of Início's cards are past the edge of their shelves (#4986). The
 * height is the poster's (3:2 of the slot's width) and `--words`, the lines
 * under it, so the row is as tall as with every card drawn. What a card draws
 * out of its slot (the focus ring, the target of the ⋯) needs the clip's
 * margin: a browser without one draws every card. */
const SKIPPED =
  'supports-[overflow-clip-margin:1rem]:[content-visibility:auto] [overflow-clip-margin:1rem] [contain-intrinsic-height:calc(10.875rem+var(--words))] min-[600px]:[contain-intrinsic-height:calc(13.5rem+var(--words))]'
/** The gap, the title and the line of facts; and the title's second name. */
const WORDS = '[--words:44.25px]'
const WORDS_TWO_NAMES = '[--words:62.5px]'

/** One card's slot on the shelf: a fixed width, snapping at the start.
 * `film`: the slot has the film's `FinderCard` and nothing else, and is not
 * drawn while off screen. */
export function ShelfItem({
  film,
  children,
}: {
  film?: { readonly secondTitle?: string }
  children: ReactNode
}) {
  return (
    <CarouselItem
      className={cx(
        'w-[7.25rem] min-[600px]:w-36',
        film && SKIPPED,
        film && (film.secondTitle ? WORDS_TWO_NAMES : WORDS),
      )}
    >
      {children}
    </CarouselItem>
  )
}
