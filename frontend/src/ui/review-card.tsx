import type { ReviewCardView } from '@filmes/finder/review-card'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import type { ReactNode } from 'react'
import { StarRow } from './ds/star-row'

// The card of a review in the rails of a title's page (#4536, spec #4515), from Trakt and from the Finder: large stars,
// up to four lines, who wrote it and the day. All of it is one button, which opens the whole text in a sheet. The text
// of a spoiler is not in the card (`review-card.ts`).

/** Four lines under the stars and over the author, in the frame's rail. */
export const REVIEW_CARD = { width: 'w-72', height: 'h-56' }

export function ReviewCard({
  review: { author, rating, day, text, language, dir, notice },
  face,
  onOpen,
}: {
  review: ReviewCardView
  /** Her Avatar or her initial, 32px. */
  face: ReactNode
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      className="flex size-full cursor-pointer flex-col items-start gap-2 rounded-md border border-line bg-raised p-4 text-left hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      {rating !== null && <StarRow rating={rating} className="-ml-0.5" />}
      {notice && (
        <span className="line-clamp-1 text-caption text-fg-2">{notice}</span>
      )}
      {text === null ? (
        <span className="flex flex-col gap-1 text-body-m">
          <span className="text-fg-2">{TITLE_PAGE.spoiler}</span>
          <span className="underline underline-offset-3">
            {TITLE_PAGE.showSpoiler}
          </span>
        </span>
      ) : (
        <span
          lang={language}
          dir={dir}
          className={`w-full text-body-m break-words ${notice ? 'line-clamp-3' : 'line-clamp-4'}`}
        >
          {text}
        </span>
      )}
      <span className="mt-auto flex w-full items-center gap-2.5">
        <span aria-hidden="true" className="flex shrink-0">
          {face}
        </span>
        <span className="flex min-w-0 flex-col">
          <bdi className="truncate text-title-s">{author}</bdi>
          <span className="truncate text-caption text-fg-2 tabular-nums">
            {day}
          </span>
        </span>
      </span>
    </button>
  )
}

/** The initial of someone who is no Pessoa of the Finder. */
export const StrangerFace = ({ name }: { name: string }) => (
  <span className="inline-flex size-8 items-center justify-center rounded-full bg-sunken text-control-s text-fg-2">
    {Array.from(name)[0]?.toUpperCase()}
  </span>
)
