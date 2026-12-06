import { publicStatsPath } from '#/content/paths'
import type { PublicYearInReviewPage } from '#/platform/public-stats'
import { ImportsFrame } from './imports'
import { PageHead } from './kit/page-head'
import { Alert } from './person-parts'
import { YearStoryView } from './year-in-review'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

// Her Retrospectiva on her Perfil (#627, map #586), at
// `/u/<handle>/retrospectiva/<ano>`: the story of her own page without her
// Sessions, the Filme escolhido or anyone else.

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
        <YearStoryView review={page.review} covers={page.covers} />
      )}
    </ImportsFrame>
  )
}
