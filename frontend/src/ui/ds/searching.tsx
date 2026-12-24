import { FILTER_LAYOUT_WORDS } from '@filmes/finder/filter-layout'
import { Skeleton, SkeletonText } from './skeleton'

// A search on its way (#3370): the shape of what it brings, from the first letter to the answer
// (`@filmes/finder/typed-search`), where the answer lands. The app's are in `filter-page-screen.tsx` and
// `title-finder.tsx`.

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
        <Skeleton
          key={width}
          width={width}
          shape="seat"
          className="h-control"
        />
      ))}
    </span>
  )
}

/** Over the chips, where the page heads its filters. */
export const SearchingHeading = () => (
  <SkeletonText width="8rem" className="mb-2 text-title-s" />
)

/** The rows of a search on its way (#3370), as tall as the ones it brings. */
export function SearchingRows() {
  return (
    <div data-searching>
      <Words />
      {['60%', '45%', '70%'].map((width) => (
        <span key={width} className="flex items-center gap-2.5 px-3 py-1.5">
          <Skeleton shape="xs" className="aspect-2/3 w-10 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <SkeletonText width={width} />
            <SkeletonText width="35%" className="text-caption" />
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
          <SkeletonText width={width} />
          <SkeletonText width="6rem" className="text-caption" />
        </span>
      ))}
    </div>
  )
}
