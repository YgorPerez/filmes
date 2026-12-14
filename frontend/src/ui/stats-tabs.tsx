import { AppLink } from '#/ui/app-link'
import { statsPath, yearInReviewPath, type StatsKind } from '#/content/paths'
import { CHOSEN_CURRENT } from './ds/chosen'
import { buttonVariants } from './kit/button-variants'
import { STATS } from './stats.copy'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has
// an Assistida in, the latest first. Each tab is a link (`?ano=2025`), so
// switching works without JavaScript. A year with her Retrospectiva on
// offer (#624) leads to it under the tabs; in the app every year tab does,
// since the Retrospectiva of a year not offered yet says when it opens, and
// "Tudo" leads to the latest one on offer (#927). The kind switch (#629)
// sits above them. On her Perfil (#627) the links are the public ones. With
// the JavaScript, the router opens a tab in place, read ahead when the
// finger goes down on it (`data-route`, #1041).

/** Where a tab and a Retrospectiva lead. */
export interface StatsLinks {
  readonly stats: (slug: string, year: number | null, kind: StatsKind) => string
  readonly review: (slug: string, year: number, kind: StatsKind) => string
  /** The Retrospectiva page tells a year not offered yet too (#927), so
   * every year tab leads to it. */
  readonly anyYear?: boolean
}

// The year shown is her choice: the chosen look (#1283).
const TAB = buttonVariants({ variant: 'option', className: CHOSEN_CURRENT })

const KINDS: ReadonlyArray<StatsKind> = ['films', 'shows', 'all']

/** One kind in the track: the segmented control's look (`ds/segmented`),
 * as links, since each one is a page (#1239). */
const KIND =
  'flex min-h-10 flex-1 items-center justify-center rounded-sm px-3 text-control-s text-fg-2 transition-colors duration-(--duration-state) hover:text-fg aria-[current=page]:bg-lifted aria-[current=page]:font-bold aria-[current=page]:text-fg'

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
    <nav
      aria-label={STATS.kinds.label}
      className="inline-flex w-full max-w-sm rounded-md bg-sunken p-1 font-ui"
    >
      {KINDS.map((kind) => (
        <AppLink
          key={kind}
          href={href(kind)}
          data-route
          aria-current={kind === current ? 'page' : undefined}
          className={KIND}
        >
          {STATS.kinds[kind]}
        </AppLink>
      ))}
    </nav>
  )
}

const OWN_LINKS: StatsLinks = {
  stats: statsPath,
  review: yearInReviewPath,
  anyYear: true,
}

/** The Retrospectiva the tabs lead to: the year shown, or all time the
 * latest on offer; null for none. */
const reviewOf = (
  current: number | null,
  reviewYears: ReadonlyArray<number>,
  links: StatsLinks,
) =>
  current === null
    ? (reviewYears[0] ?? null)
    : links.anyYear === true || reviewYears.includes(current)
      ? current
      : null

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
  /** The years of her Retrospectivas on offer, the latest first. */
  reviewYears: ReadonlyArray<number>
  /** What the page counts (#629), kept by every tab. */
  kind?: StatsKind
  /** The app's pages unless said. */
  links?: StatsLinks
}) {
  if (years.length === 0) return null
  const tabs = [null, ...years.toReversed()]
  const review = reviewOf(current, reviewYears, links)
  return (
    <div className="flex flex-col items-start gap-md">
      <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-sm">
        {tabs.map((year) => (
          <AppLink
            key={year ?? 'all'}
            href={links.stats(slug, year, kind)}
            data-route
            aria-current={year === current ? 'page' : undefined}
            className={TAB}
          >
            {year ?? STATS.tabs.all}
          </AppLink>
        ))}
      </nav>
      {review !== null && (
        <AppLink
          href={links.review(slug, review, kind)}
          className={buttonVariants({ variant: 'link' })}
        >
          {YEAR_IN_REVIEW.link.year(review)} →
        </AppLink>
      )}
    </div>
  )
}
