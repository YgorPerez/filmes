import type { PublicStats } from '@filmes/engine'
import {
  publicStatsPath,
  publicYearInReviewPath,
  type StatsKind,
  publicYearInReviewImagePath,
} from '#/content/paths'
import { ImportsFrame } from './imports'
import { PageHead } from './ds/page-head'
import { Alert } from './person-parts'
import { PUBLIC_STATS } from './group-members'
import { PeriodTabs, StatsBody, StatsYearTabs, type StatsLinks } from './stats'
import { STATS } from './stats-kinds'
import type { PublicYearInReviewPage } from '#/platform/public-stats'
import { ReviewBody, YearInReviewShare } from './year-in-review'
import {
  YEAR_IN_REVIEW,
  YEAR_IN_REVIEW_CARD,
} from './year-in-review-card-films'

// Her Estatísticas on her Perfil (#627, map #586), at
// `/u/<handle>/estatisticas`, open to anyone who may see the Perfil: the
// sections of her own page over what she may show (no private Diário
// entry, no watchlist), with the year tabs and the way to each
// Retrospectiva leading to the Perfil's pages. Nothing of a Session or of
// another Pessoa: the engine gives none.

const PUBLIC_LINKS: StatsLinks = {
  stats: publicStatsPath,
  review: publicYearInReviewPath,
}

export function PublicStatsScreen({
  handle,
  page,
  kind = 'films',
}: {
  handle: string
  /** Null when the engine cannot run here. */
  page: PublicStats | null
  /** What the page counts (#629); the films unless said. */
  kind?: StatsKind
}) {
  const name = page?.name ?? handle
  const year = page === null || page.period === 'all' ? null : page.period.year
  return (
    <ImportsFrame back={PUBLIC_STATS.back(name)} backTo={`/u/${handle}`}>
      <PageHead
        title={STATS.title(false, name)}
        lead={STATS.lead(false, name, year)}
      />
      {page !== null && (
        <PeriodTabs
          stats={page}
          kind={kind}
          kindHref={(k) => publicStatsPath(handle, year, k)}
        >
          <StatsYearTabs
            slug={handle}
            years={page.tabs.years}
            current={year}
            reviewYears={page.reviewYears}
            kind={kind}
            links={PUBLIC_LINKS}
          />
        </PeriodTabs>
      )}
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : (
        <StatsBody
          stats={{ ...page, person: page.handle }}
          year={year}
          kind={kind}
          own={false}
          name={name}
          noFilms={
            <p className="text-ink-2">
              {year === null
                ? PUBLIC_STATS.empty(name)
                : STATS.emptyYear(false, name, year)}
            </p>
          }
        />
      )}
    </ImportsFrame>
  )
}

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
