import { AppLink } from './ds/button'
import { ARRIVALS_PATH } from '#/content/arrivals'
import { GALLERY_PATH } from '#/content/gallery-search'
import { RELEASES_PATH } from '#/content/releases-address'
import { cx } from './ds/cx'

const EXPLORE_TABS = {
  title: 'Explorar',
  label: 'O que explorar',
  catalog: 'Catálogo',
  releases: 'Lançamentos',
  arrivals: 'Chegou',
} as const

// Explorar's head (#1478): the tab's title and its three views, Catálogo
// (the Galeria's grid), Lançamentos and Chegou, as underlined tabs. Each is
// a link, so they work before the JavaScript; the current one says so with
// `aria-current` and its velvet rule, not by tone alone. Chegou only when
// one of her Casas has Serviços (#1419).

type ExploreView = 'catalog' | 'releases' | 'arrivals'

export function ExploreTabs({
  current,
  arrivals,
}: {
  current: ExploreView
  /** Whether Chegou has something to say: one of her Casas has Serviços. */
  arrivals: boolean
}) {
  const views = [
    { view: 'catalog', href: GALLERY_PATH, label: EXPLORE_TABS.catalog },
    { view: 'releases', href: RELEASES_PATH, label: EXPLORE_TABS.releases },
    ...(arrivals || current === 'arrivals'
      ? [
          {
            view: 'arrivals',
            href: ARRIVALS_PATH,
            label: EXPLORE_TABS.arrivals,
          },
        ]
      : []),
  ] as const
  return (
    <header className="flex flex-col gap-2 font-ui text-fg">
      <h1 className="text-display font-stretch-condensed min-[900px]:text-display-wide">
        {EXPLORE_TABS.title}
      </h1>
      <nav
        aria-label={EXPLORE_TABS.label}
        className="flex gap-5 border-b border-line"
      >
        {views.map(({ view, href, label }) => (
          <AppLink
            key={view}
            href={href}
            aria-current={view === current ? 'page' : undefined}
            className={cx(
              '-mb-px inline-flex min-h-11 items-center border-b-2 text-control-m no-underline transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
              view === current
                ? 'border-brand font-bold text-fg'
                : 'border-transparent text-fg-2 hover:text-fg',
            )}
          >
            {label}
          </AppLink>
        ))}
      </nav>
    </header>
  )
}
