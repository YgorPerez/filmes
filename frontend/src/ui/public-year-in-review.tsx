import {
  publicStatsPath,
  publicYearInReviewImagePath,
  publicYearInReviewPath,
  type StatsKind,
} from '#/content/paths'
import type { PublicYearInReviewPage } from '#/platform/public-stats'
import { ImportsFrame } from './imports'
import { PageHead } from './kit/page-head'
import { Alert } from './person-parts'
import { ReviewBody } from './year-in-review'
import { YEAR_IN_REVIEW } from './year-in-review.copy'
import { YEAR_IN_REVIEW_CARD } from './year-in-review-card.copy'
import { YearInReviewShare } from './year-in-review-share'

// Her Retrospectiva on her Perfil (#627, map #586), at
// `/u/<handle>/retrospectiva/<ano>`: the story of her own page without her
// Sessions, the Filme escolhido or anyone else, with its image to share
// (#628) under the title.

export function PublicYearInReviewScreen({
  handle,
  year,
  page,
  kind = 'films',
}: {
  handle: string
  year: number
  /** Null when the engine cannot run here. */
  page: PublicYearInReviewPage | null
  /** What the story counts (#629); the films unless said. */
  kind?: StatsKind
}) {
  const name = page?.review.name ?? handle
  return (
    <ImportsFrame
      back={YEAR_IN_REVIEW.back}
      backTo={publicStatsPath(handle, year, kind)}
    >
      <PageHead
        title={YEAR_IN_REVIEW.title(false, name, year)}
        lead={YEAR_IN_REVIEW.lead(false, name, year)}
      />
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : (
        <ReviewBody
          review={page.review}
          covers={page.covers}
          kind={kind}
          kindHref={(k) => publicYearInReviewPath(handle, year, k)}
          empty={(k) =>
            k === 'shows'
              ? YEAR_IN_REVIEW.shows.empty(false, name, year)
              : YEAR_IN_REVIEW.empty(false, name, year)
          }
        >
          <YearInReviewShare
            href={publicYearInReviewImagePath(handle, year, 'story')}
            fileName={YEAR_IN_REVIEW_CARD.share.fileName(handle, year)}
            title={YEAR_IN_REVIEW_CARD.share.title(name, year)}
          />
        </ReviewBody>
      )}
    </ImportsFrame>
  )
}
