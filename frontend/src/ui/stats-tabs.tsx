import { statsPath, yearInReviewPath } from '#/content/paths'
import { buttonVariants } from './kit/button-variants'
import { STATS } from './stats.copy'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has
// an Assistida in, the latest first. Each tab is a link (`?ano=2025`), so
// switching works without JavaScript. A year with her Retrospectiva on
// offer (#624) leads to it under the tabs. On her Perfil (#627) the links
// are the public ones.

/** Where a tab and a Retrospectiva lead. */
export interface StatsLinks {
  readonly stats: (slug: string, year: number | null) => string
  readonly review: (slug: string, year: number) => string
}

const OWN_LINKS: StatsLinks = { stats: statsPath, review: yearInReviewPath }

export function StatsYearTabs({
  slug,
  years,
  current,
  reviewYears,
  links = OWN_LINKS,
}: {
  slug: string
  /** Her years with an Assistida, the oldest first, as the engine gives. */
  years: ReadonlyArray<number>
  /** The year shown; null is all time. */
  current: number | null
  /** The years of her Retrospectivas on offer. */
  reviewYears: ReadonlyArray<number>
  /** The app's pages unless said. */
  links?: StatsLinks
}) {
  if (years.length === 0) return null
  const tabs = [null, ...years.toReversed()]
  return (
    <div className="flex flex-col items-start gap-md">
      <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-sm">
        {tabs.map((year) => (
          <a
            key={year ?? 'all'}
            href={links.stats(slug, year)}
            aria-current={year === current ? 'page' : undefined}
            className={buttonVariants({
              variant: 'option',
              className:
                'aria-[current=page]:border-2 aria-[current=page]:border-ink aria-[current=page]:bg-surface-2',
            })}
          >
            {year ?? STATS.tabs.all}
          </a>
        ))}
      </nav>
      {current !== null && reviewYears.includes(current) && (
        <a
          href={links.review(slug, current)}
          className={buttonVariants({ variant: 'link' })}
        >
          {YEAR_IN_REVIEW.link.year(current)} →
        </a>
      )}
    </div>
  )
}
