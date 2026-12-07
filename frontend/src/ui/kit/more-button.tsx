import { buttonVariants } from './button-variants'
import type { ListPages } from './infinite-list'
import { PendingLine } from './pending-line'

// The foot of a list that grows as it scrolls (#894): the button that asks
// for the next page by hand (by keyboard, or where scrolling did not), what
// it waits for while the page comes, and why it did not come, with the way
// to ask again.

/** The next page, as the route's infinite query gives it. */
export type MorePages = Pick<ListPages<unknown>, 'more' | 'loading' | 'failed'>

/** The list's words: the button, while it waits, the failure and the
 * button after it. */
export interface MoreWords {
  readonly more: string
  readonly loading: string
  readonly failed: string
  readonly retry: string
}

export function MoreButton({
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
    <div className="flex flex-col items-center gap-xs">
      {failed && (
        <p role="status" className="text-meta text-ink-2">
          {words.failed}
        </p>
      )}
      <button
        type="button"
        aria-disabled={more.loading}
        onClick={() => {
          if (!more.loading) onMore()
        }}
        className={buttonVariants({ variant: 'option' })}
      >
        {more.loading ? (
          <PendingLine label={words.loading} />
        ) : failed ? (
          words.retry
        ) : (
          words.more
        )}
      </button>
    </div>
  )
}
