import { Button } from './button'
import { PosterCardSkeleton } from './poster-card'
import { SkeletonText } from './skeleton'

// The foot of a list that grows as it scrolls (#992): while the next page
// comes, the skeletons of what will land, cards or rows (no spinner, and
// the waiting words only for the screen reader, #1237); when it
// did not come, why, and the way to ask again; otherwise the button that
// asks by hand (by keyboard, or where scrolling did not).

export interface LoadMoreWords {
  readonly more: string
  /** For the screen reader while the page comes. */
  readonly loading: string
  readonly failed: string
  readonly retry: string
}

export function LoadMore({
  loading,
  failed,
  words,
  onMore,
  skeletons = 3,
  shape = 'cards',
}: {
  loading: boolean
  failed: boolean
  words: LoadMoreWords
  onMore: () => void
  /** How many skeletons stand for the coming page; 0, none. */
  skeletons?: number
  /** Cards in a poster grid, or rows of a list. */
  shape?: 'cards' | 'rows'
}) {
  const stuck = failed && !loading
  return (
    <div className="flex flex-col items-center gap-3 font-ui">
      {loading && skeletons > 0 && shape === 'rows' && (
        <div className="flex w-full flex-col">
          {Array.from({ length: skeletons }, (_, i) => (
            <RowSkeleton key={i} />
          ))}
        </div>
      )}
      {loading && skeletons > 0 && shape === 'cards' && (
        <div className="grid w-full grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5">
          {Array.from({ length: skeletons }, (_, i) => (
            <PosterCardSkeleton
              key={i}
              className={i >= 3 ? 'max-[559px]:hidden' : undefined}
            />
          ))}
        </div>
      )}
      {loading && (
        <p role="status" className="sr-only">
          {words.loading}
        </p>
      )}
      {stuck && (
        <p role="status" className="text-caption text-fg-2">
          {words.failed}
        </p>
      )}
      <Button
        variant="secondary"
        aria-disabled={loading}
        onClick={() => {
          if (!loading) onMore()
        }}
        className="aria-disabled:opacity-50"
      >
        {stuck ? words.retry : words.more}
      </Button>
    </div>
  )
}

/** A row of a people or feed list while it comes: a name and a line. */
function RowSkeleton() {
  return (
    <div aria-hidden="true" className="py-2.5">
      <SkeletonText width="45%" className="text-title-s" />
      <SkeletonText width="70%" className="text-caption" />
    </div>
  )
}
