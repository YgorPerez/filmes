import { AppLink } from './ds/button'
import { ARRIVALS_PATH } from '#/content/film-page'
import { GALLERY_PATH } from '#/content/gallery-search'
import { RELEASES_PATH, filmPath } from '#/content/paths'
import { cx } from './ds/cx'
import { WATCH, type ProviderGroup, providerGroups } from './service-ids'
import type { ArrivalCard, ArrivalsScreenPage } from '#/platform/people'
import { longDate, dayAndMonth } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/notice'
import { Poster } from './ds/poster'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { type MorePages, LoadMoreFoot, PagedList, SocialPage } from './feed'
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

const ARRIVALS = {
  title: 'Chegou',
  lead: 'Os filmes das listas de vocês que chegaram a um serviço da Casa. O filmes confere todo dia.',
  /** "Chegou na Netflix". */
  on: (service: string) => `Chegou na ${service}`,
  /** The list of services did not open: the service has no name. */
  onSome: 'Chegou a um serviço da Casa',
  /** The Casa's name, when she has more than one. */
  household: (name: string) => `em ${name}`,
  see: 'Ver o filme',
  end: 'É tudo o que chegou até agora.',
  empty: {
    /** She has no Casa. */
    noHousehold: {
      title: 'Crie uma Casa primeiro',
      body: 'O Chegou olha os serviços de uma Casa. Crie a sua e diga quais streamings ela tem.',
      action: 'Criar uma Casa',
    },
    /** None of her Casas has Serviços. */
    noServices: {
      title: 'Diga os serviços da Casa',
      body: 'Marque na Casa os streamings que vocês têm. Quando um filme das listas chegar a um deles, ele aparece aqui.',
      action: 'Ver suas Casas',
    },
    /** Nothing arrived yet. */
    nothing: {
      title: 'Nada chegou ainda',
      body: 'Ponha filmes na sua lista ou no Queremos ver da Casa. O filmes confere os serviços uma vez por dia e mostra aqui o que chegar.',
      action: 'Procurar filmes na Galeria',
    },
  },
  pages: {
    more: 'Mais filmes',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais filmes.',
    retry: 'Tentar de novo',
  },
  attribution: WATCH.attribution,
} as const

// `/chegou` (#1176, map #1173): the films of the members' Watchlists and of Queremos ver that arrived on a Serviço of
// one of the Dono's Casas, the newest day first, as the daily check recorded them (#657). Each day is a heading over
// its rows; a row is the poster, the title, the service it arrived on with its logo, whose list it is on and the way
// to the film's page. With more than one Casa, the row names the Casa. The list grows as it scrolls (#895). The empty
// page says what is missing: a Casa, its Serviços, or films in a list.

/** A row before it is measured: the poster's height and its margins. */
const CARD_ROW = 132

const keyOf = (item: ArrivalCard) => `${item.household}-${item.film}`

/** The one thing that fills the empty page. */
const emptyOf = (page: ArrivalsScreenPage) => {
  if (page.households === 0)
    return { ...ARRIVALS.empty.noHousehold, href: '/casas/nova' }
  if (page.withServices === 0)
    return { ...ARRIVALS.empty.noServices, href: '/casas' }
  return { ...ARRIVALS.empty.nothing, href: '/explorar' }
}

type ArrivalsScreenProps = {
  /** The pages read so far, as one: the rows and the last one's `next`. */
  page: ArrivalsScreenPage
  /** The next page; none, the list holds what it has. */
  more?: MorePages
}

export function ArrivalsScreen({ page, more }: ArrivalsScreenProps) {
  const { items, next } = page
  const empty = emptyOf(page)
  return (
    <SocialPage
      title={ARRIVALS.title}
      lead={ARRIVALS.lead}
      head={<ExploreTabs current="arrivals" arrivals />}
    >
      {items.length === 0 ? (
        <EmptyState
          icon="film"
          title={empty.title}
          action={
            <AppLink
              href={empty.href}
              className={buttonClass({ variant: 'primary' })}
            >
              {empty.action}
            </AppLink>
          }
        >
          {empty.body}
        </EmptyState>
      ) : (
        <div>
          <PagedList
            items={items}
            keyOf={keyOf}
            itemId={(item) => `chegou-${keyOf(item)}`}
            renderItem={(item, index) => (
              <Row
                item={item}
                newDay={items[index - 1]?.day !== item.day}
                named={page.households > 1}
              />
            )}
            label={ARRIVALS.title}
            className="flex flex-col"
            itemClassName="flex flex-col"
            estimateRow={CARD_ROW}
            more={more}
            hasMore={next !== null}
            words={ARRIVALS.pages}
            Foot={LoadMoreFoot}
          />
          <p className="border-t border-line pt-4 text-center text-caption text-fg-2">
            {next === null && `${ARRIVALS.end} `}
            {ARRIVALS.attribution}
          </p>
        </div>
      )}
    </SocialPage>
  )
}

type RowProps = {
  item: ArrivalCard
  newDay: boolean
  /** She has more than one Casa: the row says which. */
  named: boolean
}

/** One arrival, under its day when it is the day's first. */
function Row({ item, newDay, named }: RowProps) {
  const href = filmPath(item.film)
  const { name, logo } = item.service
  return (
    <>
      {newDay && (
        <h2 className="pt-5 pb-2 text-overline text-fg-2 uppercase tabular-nums">
          {longDate(item.day)}
        </h2>
      )}
      <div className="flex gap-3 border-t border-line py-3.5">
        {/* The title is the link a screen reader hears. */}
        <AppLink
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          className="block w-16 shrink-0 self-start"
        >
          <Poster
            src={item.poster}
            title={item.title}
            sizes="64px"
            className="rounded-sm"
          />
        </AppLink>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-title-s text-balance font-stretch-semi-condensed">
            <AppLink
              href={href}
              className="text-fg underline-offset-3 hover:underline"
            >
              {item.title}
            </AppLink>
            {item.year !== null && (
              <span className="text-fg-2 tabular-nums"> ({item.year})</span>
            )}
          </h3>
          <p className="flex items-center gap-2 text-body-m">
            {name !== null && (
              <ServiceLogo name={name} logo={logo} className="size-6" />
            )}
            {name === null ? ARRIVALS.onSome : ARRIVALS.on(name)}
          </p>
          <p className="text-caption text-pretty text-fg-2">
            {item.whose}
            {named && ` · ${ARRIVALS.household(item.householdName)}`}
          </p>
          <AppLink
            href={href}
            className={buttonClass({
              variant: 'quiet',
              className: '-ml-2 self-start',
            })}
          >
            {ARRIVALS.see}
          </AppLink>
        </div>
      </div>
    </>
  )
}

/** The page while it loads: its title and three rows in a row's shape. */
export function ArrivalsSkeleton() {
  return (
    <SocialPage
      title={ARRIVALS.title}
      lead={ARRIVALS.lead}
      head={<ExploreTabs current="arrivals" arrivals />}
      busy
    >
      <div className="flex flex-col">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex gap-3 border-t border-line py-3.5">
            <Skeleton className="aspect-[2/3] w-16 shrink-0 rounded-sm" />
            <div className="flex flex-1 flex-col gap-1">
              <SkeletonText width="60%" className="text-title-s" />
              <SkeletonText width="45%" />
              <SkeletonText width="35%" className="text-caption" />
            </div>
          </div>
        ))}
      </div>
    </SocialPage>
  )
}
