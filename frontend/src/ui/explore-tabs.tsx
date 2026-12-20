import { AppLink } from './ds/button'
import { ARRIVALS_PATH } from '#/content/film-page'
import { GALLERY_PATH } from '#/content/gallery-search'
import { RELEASES_PATH } from '#/content/paths'
import { cx } from './ds/cx'
import { dayAndMonth } from './dates'
import { WATCH, type ProviderGroup, providerGroups } from './service-ids'
import type { WatchProvider, WatchProviders } from '@filmes/engine'
import { useState, useId, type ReactNode } from 'react'
import { initialsOf as providerInitials } from './social-queries'

const EXPLORE_TABS = {
  title: 'Explorar',
  label: 'O que explorar',
  catalog: 'Catálogo',
  releases: 'Lançamentos',
  arrivals: 'Chegou',
} as const

// Explorar's head (#1478): the tab's title and its three views, Catálogo (the Galeria's grid), Lançamentos and
// Chegou, as underlined tabs. Each is a link, so they work before the JavaScript; the current one says so with
// `aria-current` and its velvet rule, not by tone alone. Chegou only when one of her Casas has Serviços (#1419).

type ExploreView = 'catalog' | 'releases' | 'arrivals'

export function ExploreTabs({
  current,
  arrivals,
  aside,
}: {
  current: ExploreView
  /** Whether Chegou has something to say: one of her Casas has Serviços. */
  arrivals: boolean
  /** At the right of the title: the Catálogo's mode switch (#1803). */
  aside?: ReactNode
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
      <div className="flex items-end justify-between gap-3">
        <h1 className="min-w-0 text-display font-stretch-condensed min-[900px]:text-display-wide">
          {EXPLORE_TABS.title}
        </h1>
        {aside && <div className="shrink-0 pb-1">{aside}</div>}
      </div>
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

// A streaming service's logo (#938), wherever a service shows: the Casa's Serviços, Só o que temos and Onde assistir.
// The logo is TMDB's image; one TMDB has none for, or that fails to load (a recording's made-up path, a blocked
// request), is the service's initials on surface-2, so a toggle never shows a broken image. An image that failed
// before the page hydrated fires no `error` for React: the ref looks at it then. The initials are drawn by CSS
// (`data-initials`), not text: a row's name is written beside them, and the labelled one says the name instead.

/** The image failed: complete, with nothing drawn. */
const broken = (image: HTMLImageElement) =>
  image.complete && image.naturalWidth === 0

export function ServiceLogo({
  name,
  logo,
  labelled = false,
  className,
}: {
  name: string
  logo: string | null
  /** Its name is its accessible text: no written name goes beside it. */
  labelled?: boolean
  /** The size, `size-8` by default. */
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const box = cx('size-8 shrink-0 rounded-case border border-rule', className)
  if (logo === null || failed)
    return (
      <span
        {...(labelled
          ? { role: 'img', 'aria-label': name }
          : { 'aria-hidden': true })}
        data-logo="initials"
        data-initials={providerInitials(name)}
        className={cx(
          box,
          'inline-flex items-center justify-center bg-surface-2 font-display text-avatar leading-none font-semibold text-ink before:content-[attr(data-initials)]',
        )}
      />
    )
  return (
    <img
      ref={(image) => {
        if (image !== null && broken(image)) setFailed(true)
      }}
      src={logo}
      alt={labelled ? name : ''}
      loading="lazy"
      width={32}
      height={32}
      onError={() => setFailed(true)}
      className={cx(box, 'object-cover')}
    />
  )
}

// "Onde assistir" (#482): the services that offer the film in Brazil, from TMDB's watch providers (JustWatch's data,
// #478), on the Cartaz's card, the film's sheet and Hoje é este. A row per kind of offer, assinatura, grátis ou com
// anúncios, aluguel and compra, each service by its logo (its name for a screen reader, and written when TMDB has no
// logo); one link out to TMDB's watch page, which sends to JustWatch; and "dados: JustWatch", which its terms ask for
// wherever the data shows, the one notice on a card (#292). TMDB knows the film with no offer in Brazil: one line
// says so. No value (TMDB off or does not know it): nothing.

export function WatchProvidersBlock({
  providers,
}: {
  /** The engine's; absent when TMDB did not answer or does not know the
   * film. */
  providers: WatchProviders | undefined
}) {
  const heading = useId()
  if (providers === undefined) return null
  const groups = providerGroups(providers)
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-xs">
      <p id={heading} className="font-display text-label text-ink-2 uppercase">
        {WATCH.title}
      </p>
      {groups.length === 0 ? (
        <p className="text-meta text-ink-2">{WATCH.none}</p>
      ) : (
        groups.map((group) => <Offers key={group.key} group={group} />)
      )}
      <p className="flex flex-wrap items-center gap-x-sm text-source text-ink-2">
        {groups.length > 0 && providers.link !== null && (
          <AppLink
            href={providers.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-touch items-center text-meta text-ink underline"
          >
            {WATCH.more}
            <span className="sr-only"> {WATCH.newTab}</span>
          </AppLink>
        )}
        <span>{WATCH.attribution}</span>
        <span>{WATCH.checked(dayAndMonth(providers.checkedOn))}</span>
      </p>
    </section>
  )
}

/** One kind of offer: its name, then the services' logos. */
function Offers({ group }: { group: ProviderGroup }) {
  const label = useId()
  return (
    <div className="flex flex-wrap items-center gap-x-sm gap-y-2xs">
      <span id={label} className="min-w-[9ch] text-meta text-ink-2">
        {group.label}
      </span>
      <ul aria-labelledby={label} className="flex flex-wrap gap-xs">
        {group.offers.map((offer) => (
          <li key={offer.id} className="flex">
            <Service offer={offer} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A service: its logo, or its name on a pill when TMDB has none; a logo
 * that fails to load is its initials (#938). */
function Service({ offer }: { offer: WatchProvider }) {
  if (offer.logo === null)
    return (
      <span className="inline-flex h-8 items-center rounded-pill bg-surface-2 px-2.25 font-display text-chip text-ink">
        {offer.name}
      </span>
    )
  return <ServiceLogo name={offer.name} logo={offer.logo} labelled />
}
