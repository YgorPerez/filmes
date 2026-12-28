import { TITLE_PAGE } from '@filmes/finder/title-page'
import type { ReviewCardView } from '@filmes/finder/review-card'
import type { QueryKey } from '@tanstack/react-query'
import { type ComponentProps, Fragment, type ReactNode, useState } from 'react'
import { Sheet } from './ds/sheet'
import { PreviewCard, PreviewSection } from './preview-section'
import { ReviewCard } from './review-card'

// A rail of reviews on a title's page (#4536), the Finder's Resenhas and the ones from Trakt: each card opens its whole
// review in a sheet.

/** Four lines under the stars and over the author. */
const CARD = { width: 'w-72', height: 'h-56' }

type Preview<T, K extends QueryKey> = ComponentProps<
  typeof PreviewSection<readonly T[], K>
>

export function ReviewSection<T, K extends QueryKey>({
  items,
  view,
  children,
  ...section
}: Pick<Preview<T, K>, 'id' | 'words' | 'query' | 'sheet'> & {
  /** The reviews as the page has them now, over the ones `query` keeps. */
  items?: readonly T[]
  /** What the card of one shows. */
  view: (one: T) => { id: string; review: ReviewCardView; face: ReactNode }
  /** A whole one, in the sheet, which keeps it while closed: `open` says
   * when she reads it. */
  children: (one: T, open: boolean) => ReactNode
}) {
  // The one of the sheet stays while the sheet closes.
  const [chosen, choose] = useState<string>()
  const [open, setOpen] = useState(false)
  const viewed = (list: readonly T[] = []) =>
    (items ?? list).map((one) => ({ one, ...view(one) }))
  return (
    <PreviewSection
      {...section}
      card={CARD}
      below={(list) =>
        viewed(list)
          .filter(({ id }) => id === chosen)
          .map(({ one, id, review }) => (
            <Sheet
              key="whole"
              open={open}
              onClose={() => setOpen(false)}
              title={TITLE_PAGE.writeups.by(review.author)}
              size="tall"
            >
              <Fragment key={id}>{children(one, open)}</Fragment>
            </Sheet>
          ))
      }
    >
      {(list) =>
        viewed(list).map(({ id, review, face }) => (
          <PreviewCard key={id}>
            <ReviewCard
              review={review}
              face={face}
              onOpen={() => {
                choose(id)
                setOpen(true)
              }}
            />
          </PreviewCard>
        ))
      }
    </PreviewSection>
  )
}
