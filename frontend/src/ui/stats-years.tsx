import { STATS } from '@filmes/finder/stats-words'
import { AppLink } from './ds/button'
import { buttonClass, CHOSEN_CURRENT, formButtonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { YEAR_IN_REVIEW } from './year-in-review-words'

// The years of a page of Estatísticas: its tabs (#621) and the ways to each Retrospectiva (#625).

// The year shown is her choice: the chosen look (#1283).
const TAB = formButtonClass({ variant: 'option', className: CHOSEN_CURRENT })

function focusReview(link: HTMLAnchorElement | null) {
  if (link && window.location.hash === '#' + link.id) link.focus()
}

/** The way to a year's Retrospectiva, in the link's colour with its
 * chevron (#1455). */
export function ReviewLink({ year, href }: { year: number; href: string }) {
  return (
    <AppLink
      id={'retrospectiva-' + year}
      ref={focusReview}
      href={href}
      className="inline-flex min-h-11 items-center gap-1 text-control-s text-brand-ink underline-offset-4 hover:underline"
    >
      {YEAR_IN_REVIEW.link.year(year)}
      <Icon name="chevronRight" size={18} className="shrink-0" />
    </AppLink>
  )
}

export function YearTabs({
  tabs,
  current,
  pathOf,
}: {
  tabs: readonly (number | null)[]
  current: number | null
  pathOf: (year: number | null) => string
}) {
  // One period is no choice (#2990).
  if (tabs.length < 2) return null
  return (
    <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-2">
      {tabs.map((year) => (
        <AppLink
          key={year ?? 'all'}
          href={pathOf(year)}
          data-route
          aria-current={year === current ? 'page' : undefined}
          className={TAB}
        >
          {year ?? STATS.tabs.all}
        </AppLink>
      ))}
    </nav>
  )
}

/** The links to the Retrospectivas on offer (#625), the latest first,
 * each a `ReviewLink`; nothing without one. On the group's page and the
 * Casa's. */
export function ReviewYears({
  years,
  pathOf,
}: {
  years: readonly number[]
  pathOf: (year: number) => string
}) {
  if (years.length === 0) return null
  return (
    <nav aria-label="Retrospectivas">
      <ul className="flex flex-wrap gap-x-2.5 gap-y-1.5">
        {years.map((year) => (
          <li key={year}>
            <ReviewLink year={year} href={pathOf(year)} />
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** A year not offered yet (#927): when its Retrospectiva opens, and its
 * Estatísticas meanwhile. */
export function ReviewSoon({
  text,
  statsHref,
}: {
  text: {
    readonly title: string
    readonly body: string
    /** The words of the link to the year's Estatísticas. */
    readonly link?: string
  }
  /** The year's Estatísticas; none when there is no page for them. */
  statsHref?: string
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-title-m text-fg">{text.title}</h2>
      <p className="text-fg-2">{text.body}</p>
      {statsHref !== undefined && text.link !== undefined && (
        <AppLink
          href={statsHref}
          className={buttonClass({
            variant: 'quiet',
            className: '-ml-2 gap-1 self-start',
          })}
        >
          {text.link}
          <Icon name="chevronRight" size={18} className="shrink-0" />
        </AppLink>
      )}
    </section>
  )
}
