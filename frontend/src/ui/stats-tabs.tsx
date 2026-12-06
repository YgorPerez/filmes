import { statsPath, yearInReviewPath, type StatsKind } from '#/content/paths'
import { buttonVariants } from './kit/button-variants'
import { STATS } from './stats.copy'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has
// an Assistida in, the latest first. Each tab is a link (`?ano=2025`), so
// switching works without JavaScript. A year with her Retrospectiva on
// offer (#624) leads to it under the tabs. The kind switch (#629) sits
// above them. On her Perfil (#627) the links
// are the public ones.

/** Where a tab and a Retrospectiva lead. */
export interface StatsLinks {
  readonly stats: (slug: string, year: number | null, kind: StatsKind) => string
  readonly review: (slug: string, year: number, kind: StatsKind) => string
}

const TAB = buttonVariants({
  variant: 'option',
  className:
    'aria-[current=page]:border-2 aria-[current=page]:border-ink aria-[current=page]:bg-surface-2',
})

const KINDS: ReadonlyArray<StatsKind> = ['films', 'shows', 'all']

/** "Filmes / Séries / Tudo" (#629): what the page counts, each a link
 * (`?tipo=series`), so it works without JavaScript. */
export function StatsKindTabs({
  current,
  href,
}: {
  current: StatsKind
  href: (kind: StatsKind) => string
}) {
  return (
    <nav aria-label={STATS.kinds.label} className="flex flex-wrap gap-sm">
      {KINDS.map((kind) => (
        <a
          key={kind}
          href={href(kind)}
          aria-current={kind === current ? 'page' : undefined}
          className={TAB}
        >
          {STATS.kinds[kind]}
        </a>
      ))}
    </nav>
  )
}

const OWN_LINKS: StatsLinks = { stats: statsPath, review: yearInReviewPath }

export function StatsYearTabs({
  slug,
  years,
  current,
  reviewYears,
  kind = 'films',
  links = OWN_LINKS,
}: {
  slug: string
  /** Her years with an Assistida or a dated episode, the oldest first. */
  years: ReadonlyArray<number>
  /** The year shown; null is all time. */
  current: number | null
  /** The years of her Retrospectivas on offer. */
  reviewYears: ReadonlyArray<number>
  /** What the page counts (#629), kept by every tab. */
  kind?: StatsKind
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
            href={links.stats(slug, year, kind)}
            aria-current={year === current ? 'page' : undefined}
            className={TAB}
          >
            {year ?? STATS.tabs.all}
          </a>
        ))}
      </nav>
      {current !== null && reviewYears.includes(current) && (
        <a
          href={links.review(slug, current, kind)}
          className={buttonVariants({ variant: 'link' })}
        >
          {YEAR_IN_REVIEW.link.year(current)} →
        </a>
      )}
    </div>
  )
}
