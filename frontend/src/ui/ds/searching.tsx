import { FILTER_LAYOUT_WORDS } from '@filmes/finder/filter-layout'
import { ShadcnSkeleton } from '../shadcn/skeleton'
import { cx } from './cx'

// A search on its way (#3370): the shape of what it brings, from the first letter to the answer
// (`@filmes/finder/typed-search`), where the answer lands. The app's are in `filter-page-screen.tsx` and
// `title-finder.tsx`.

/** A line of words: `width` wide, as tall as its type. */
const Line = ({ width, className }: { width: string; className?: string }) => (
  <span className={cx('block', className)}>
    <ShadcnSkeleton style={{ width }} className="my-[0.3em] h-[0.9em]" />
  </span>
)

/** What the reader hears of the rows, inside them: an open list hides what is
 * around it. The chips' page has a line of its own for it. */
const Words = () => (
  <p role="status" className="sr-only">
    {FILTER_LAYOUT_WORDS.searching}
  </p>
)

/** The chips of a search on its way (#3370), as tall as the ones it brings,
 * in the row that takes them. */
export function SearchingChips() {
  return (
    <span data-searching className="contents">
      {['6rem', '8rem', '5rem', '7rem'].map((width) => (
        <ShadcnSkeleton
          key={width}
          style={{ width }}
          shape="seat"
          className="h-control"
        />
      ))}
    </span>
  )
}

/** Over the chips, where the page heads its filters. */
export const SearchingHeading = () => (
  <Line width="8rem" className="mb-2 text-title-s" />
)

/** The rows of a search on its way (#3370), as tall as the ones it brings. */
export function SearchingRows() {
  return (
    <div data-searching>
      <Words />
      {['60%', '45%', '70%'].map((width) => (
        <span key={width} className="flex items-center gap-2.5 px-3 py-1.5">
          <ShadcnSkeleton className="aspect-2/3 w-10 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Line width={width} />
            <Line width="35%" className="text-caption" />
          </span>
        </span>
      ))}
    </div>
  )
}

/** The rows of a search on its way, as tall as a tag's in O que assistir?. */
export function SearchingTags() {
  return (
    <div
      data-searching
      className="flex flex-col rounded-md border border-line bg-raised"
    >
      <Words />
      {['9rem', '12rem', '7rem'].map((width) => (
        <span key={width} className="flex flex-col px-3 py-2">
          <Line width={width} />
          <Line width="6rem" className="text-caption" />
        </span>
      ))}
    </div>
  )
}
