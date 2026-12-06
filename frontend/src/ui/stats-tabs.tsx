import { statsPath, yearInReviewPath } from '#/content/paths'
import { buttonVariants } from './kit/button-variants'
import { STATS } from './stats.copy'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has
// an Assistida in, the latest first. Each tab is a link (`?ano=2025`), so
// switching works without JavaScript. A year with her Retrospectiva on
// offer (#624) leads to it under the tabs.

export function StatsYearTabs({
  slug,
  years,
  current,
  reviewYears,
}: {
  slug: string
  /** Her years with an Assistida, the oldest first, as the engine gives. */
  years: ReadonlyArray<number>
  /** The year shown; null is all time. */
  current: number | null
  /** The years of her Retrospectivas on offer. */
  reviewYears: ReadonlyArray<number>
}) {
  if (years.length === 0) return null
  const tabs = [null, ...years.toReversed()]
  return (
    <div className="flex flex-col items-start gap-md">
      <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-sm">
        {tabs.map((year) => (
          <a
            key={year ?? 'all'}
            href={statsPath(slug, year)}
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
          href={yearInReviewPath(slug, current)}
          className={buttonVariants({ variant: 'link' })}
        >
          {YEAR_IN_REVIEW.link.year(current)} →
        </a>
      )}
    </div>
  )
}
