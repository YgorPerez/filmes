import { buttonClass } from './button'
import { SkeletonText } from './skeleton'

// The foot of a list that grows as it scrolls (#993): the button that asks
// for the next page by hand (by keyboard, or where scrolling did not),
// what it says while the page comes, and why it did not come, with the way
// to ask again. While it waits it is a skeleton line under the list's last
// row, never a spinner.

/** The next page, as the route's infinite query gives it. */
export interface MorePages {
  readonly more: () => void
  readonly loading: boolean
  readonly failed: boolean
}

/** The list's words: the button, while it waits, the failure and the
 * button after it. */
export interface MoreWords {
  readonly more: string
  readonly loading: string
  readonly failed: string
  readonly retry: string
}

export function LoadMore({
  more,
  words,
  onMore,
}: {
  more: MorePages
  words: MoreWords
  /** Asks for the page by hand. */
  onMore: () => void
}) {
  const failed = more.failed && !more.loading
  return (
    <div className="flex flex-col items-center gap-2 py-3 font-ui">
      {more.loading && (
        <div aria-hidden="true" className="flex w-full flex-col">
          <SkeletonText width="60%" />
          <SkeletonText width="40%" />
        </div>
      )}
      {failed && (
        <p role="status" className="text-caption text-fg-2">
          {words.failed}
        </p>
      )}
      <button
        type="button"
        aria-disabled={more.loading}
        onClick={() => {
          if (!more.loading) onMore()
        }}
        className={buttonClass({ variant: 'secondary' })}
      >
        {more.loading ? words.loading : failed ? words.retry : words.more}
      </button>
    </div>
  )
}
