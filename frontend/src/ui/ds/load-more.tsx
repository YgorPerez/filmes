import { Button } from './button'
import { PosterCardSkeleton } from './poster-card'

// The foot of a list that grows as it scrolls (#992): while the next page
// comes, a row of card skeletons where it will land (no spinner); when it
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
}: {
  loading: boolean
  failed: boolean
  words: LoadMoreWords
  onMore: () => void
  /** How many card skeletons stand for the coming page; 0, none. */
  skeletons?: number
}) {
  const stuck = failed && !loading
  return (
    <div className="flex flex-col items-center gap-3 font-ui">
      {loading && skeletons > 0 && (
        <div className="grid w-full grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5">
          {Array.from({ length: skeletons }, (_, i) => (
            <PosterCardSkeleton
              key={i}
              className={i >= 3 ? 'max-[559px]:hidden' : undefined}
            />
          ))}
        </div>
      )}
      {(loading || stuck) && (
        <p role="status" className="text-caption text-fg-2">
          {loading ? words.loading : words.failed}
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
