import type { PublicStats } from '@filmes/engine'
import {
  publicStatsPath,
  publicYearInReviewPath,
  type StatsKind,
} from '#/content/paths'
import { ImportsFrame } from './imports'
import { PageHead } from './kit/page-head'
import { Alert } from './person-parts'
import { PUBLIC_STATS } from './public-stats.copy'
import { PeriodTabs, StatsBody } from './stats'
import { tabYears } from './stats-kinds'
import { StatsYearTabs, type StatsLinks } from './stats-tabs'
import { STATS } from './stats.copy'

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
            years={tabYears(page)}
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
