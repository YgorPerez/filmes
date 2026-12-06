import { publicStatsPath, publicYearInReviewImagePath } from '#/content/paths'
import type { PublicYearInReviewPage } from '#/platform/public-stats'
import { ImportsFrame } from './imports'
import { PageHead } from './kit/page-head'
import { Alert } from './person-parts'
import { YearStoryView } from './year-in-review'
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
}: {
  handle: string
  year: number
  /** Null when the engine cannot run here. */
  page: PublicYearInReviewPage | null
}) {
  const name = page?.review.name ?? handle
  return (
    <ImportsFrame
      back={YEAR_IN_REVIEW.back}
      backTo={publicStatsPath(handle, year)}
    >
      <PageHead
        title={YEAR_IN_REVIEW.title(false, name, year)}
        lead={YEAR_IN_REVIEW.lead(false, name, year)}
      />
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : page.review.totals.viewings === 0 ? (
        <p className="text-ink-2">{YEAR_IN_REVIEW.empty(false, name, year)}</p>
      ) : (
        <>
          <YearInReviewShare
            href={publicYearInReviewImagePath(handle, year, 'story')}
            fileName={YEAR_IN_REVIEW_CARD.share.fileName(handle, year)}
            title={YEAR_IN_REVIEW_CARD.share.title(name, year)}
          />
          <YearStoryView review={page.review} covers={page.covers} />
        </>
      )}
    </ImportsFrame>
  )
}
