import { useNavigate, useRouteContext } from '@tanstack/react-router'
import { keepRate } from '#/content/explore-search'
import { useListPages } from './cursor-list'
import { arrivalsQuery } from './social-queries'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { AppLink } from './ds/button'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import { ARRIVALS_HREF, filmPath } from '#/content/paths'
import { WATCH } from '@filmes/finder/watch-offers'
import { ServiceLogo } from './explore-tabs'
import { FilmSheetHost, GalleryTitleSearch, useTitleSearch } from './gallery'
import { GalleryFilters } from './gallery-filters'
import { galleryQuery } from './gallery-pages'
import {
  ExploreHeader,
  FiltersButton,
  HighlightChips,
  KindChips,
  OwnOrder,
  GridRateLink,
} from './explore-header'
import type { GallerySearch } from '#/content/gallery-search'
import type {
  ArrivalCard,
  ArrivalsScreenPage,
  GalleryView,
} from '#/platform/people'
import { longDate } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/notice'
import { Poster } from './ds/poster'
import { SeenSeal } from './ds/finder-card'
import { cx } from './ds/cx'
import { seenStamp } from '@filmes/finder/title-card'
import { useRateTap } from './grid-rate'
import { type MorePages, LoadMoreFoot, PagedList } from './feed'

const ARRIVALS = {
  title: 'Chegou',
  lead: 'Os títulos das listas de vocês que chegaram a um serviço da Casa. O Finder confere todo dia.',
  /** "Chegou na Netflix". */
  on: (service: string) => `Chegou na ${service}`,
  /** The list of services did not open: the service has no name. */
  onSome: 'Chegou a um serviço da Casa',
  /** The Casa's name, when she has more than one. */
  household: (name: string) => `em ${name}`,
  see: 'Ver o título',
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
      body: 'Marque na Casa os streamings que vocês têm. Quando um título das listas chegar a um deles, ele aparece aqui.',
      action: 'Ver suas Casas',
    },
    /** Nothing arrived yet. */
    nothing: {
      title: 'Nada chegou ainda',
      body: 'Ponha títulos na sua lista ou no Queremos ver da Casa. O Finder confere os serviços uma vez por dia e mostra aqui o que chegar.',
      action: 'Procurar títulos na Galeria',
    },
  },
  pages: {
    more: 'Mais títulos',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais títulos.',
  },
  attribution: WATCH.attribution,
} as const

// Chegou (#1176, map #1173; a Destaque of Explorar since #2715): the films of the members' Watchlists and of Queremos ver that arrived on a Serviço of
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
  /** Goes to the Galeria of the search box's query. */
  onSearch: (next: GallerySearch) => void
  /** The Galeria's options, once she has opened Filtros (`onFilters`). */
  options?: GalleryView['options']
  onFilters: () => void
}

/** Chegou as a Destaque of Explorar (#2715): under its header, the box
 * that searches the Galeria, its Filtros, which lead there too (#2970), the
 * one order it has, the kinds and the Destaques with Chegou on; then the
 * lead and the list. */
function ArrivalsScreen({
  page,
  more,
  onSearch,
  options,
  onFilters,
}: ArrivalsScreenProps) {
  const field = useTitleSearch({}, onSearch)
  return (
    <>
      <GalleryFilters
        options={options}
        search={{}}
        onSearch={onSearch}
        opener={(open) => (
          <ExploreHeader
            search={
              <>
                <GalleryTitleSearch field={field} />
                <FiltersButton
                  on={0}
                  onOpen={() => {
                    onFilters()
                    open()
                  }}
                />
                <OwnOrder
                  order={EXPLORE_WORDS.ownOrder.chegou}
                  href={ARRIVALS_HREF}
                  sizes={false}
                />
              </>
            }
            rate={<GridRateLink />}
            row={{
              kinds: <KindChips none />,
              highlights: <HighlightChips current="chegou" arrivals />,
            }}
          />
        )}
      />
      <p className="text-body-m text-pretty text-fg-2">{ARRIVALS.lead}</p>
      <ArrivalsList page={page} more={more} />
    </>
  )
}

function ArrivalsList({
  page,
  more,
}: Pick<ArrivalsScreenProps, 'page' | 'more'>) {
  const { items, next } = page
  const empty = emptyOf(page)
  return (
    <>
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
    </>
  )
}

type RowProps = {
  item: ArrivalCard
  newDay: boolean
  /** She has more than one Casa: the row says which. */
  named: boolean
}

/** One arrival, under its day when it is the day's first. */
/** What a tap on the film of a row does and what its poster says under Dar
 * notas (#3174). */
function useRowRate(item: ArrivalCard) {
  const { mark, written, open, link } = useRateTap({
    id: item.film,
    title: item.title,
    year: item.year,
  })
  return { said: mark ?? written, open, link }
}

/** The title is the link a screen reader hears, not this one. */
function RowPoster({ item }: { item: ArrivalCard }) {
  const { said, open, link } = useRowRate(item)
  return (
    <AppLink
      href={filmPath(item.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="relative block w-16 shrink-0 self-start"
      onClick={link.onClick}
    >
      <Poster
        src={item.poster}
        title={item.title}
        sizes="64px"
        className={cx(
          'rounded-sm',
          open && 'outline-2 outline-offset-2 outline-brand-ink',
        )}
      />
      {said !== null && (
        <span className="@container absolute inset-x-1 bottom-1">
          <SeenSeal mark={said} />
        </span>
      )}
    </AppLink>
  )
}

function RowTitle({ item }: { item: ArrivalCard }) {
  const { said, link } = useRowRate(item)
  return (
    <h3 className="text-title-s text-balance font-stretch-semi-condensed">
      <AppLink
        href={filmPath(item.film)}
        {...link}
        className="text-fg underline-offset-3 hover:underline"
      >
        {item.title}
        {said !== null && (
          <span className="sr-only">{`, ${seenStamp(said)}`}</span>
        )}
      </AppLink>
      {item.year !== null && (
        <span className="text-fg-2 tabular-nums"> ({item.year})</span>
      )}
    </h3>
  )
}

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
        <RowPoster item={item} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <RowTitle item={item} />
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

/** Chegou under Explorar's header (#2715): what arrived on the Serviços
 * of her Casas, a page at a time (#895). */
export function Arrivals({
  list,
  person,
  onSearch,
}: {
  list: MorePages & { pages: readonly (ArrivalsScreenPage | null)[] }
  person: string | undefined
  onSearch: (next: GallerySearch) => void
}) {
  // Filtros over Chegou are the Galeria's (#2970): their options come with
  // its first page, read once she opens them.
  const [filtering, setFiltering] = useState(false)
  const gallery = useInfiniteQuery({
    ...galleryQuery({}, person),
    enabled: filtering,
  }).data?.pages[0]
  const read = list.pages.filter((page) => page !== null)
  const first = read[0]
  return (
    <FilmSheetHost>
      <ArrivalsScreen
        page={{
          items: read.flatMap((p) => p.items),
          next: read.at(-1)?.next ?? null,
          households: first?.households ?? 0,
          withServices: first?.withServices ?? 0,
        }}
        more={list}
        onSearch={onSearch}
        options={gallery?.options}
        onFilters={() => setFiltering(true)}
      />
    </FilmSheetHost>
  )
}

/** Chegou (`Arrivals`), a page at a time (#895). */
export function ArrivalsRoute() {
  const navigate = useNavigate({ from: '/explorar' })
  return (
    <Arrivals
      list={useListPages(arrivalsQuery())}
      person={useRouteContext({ from: '/explorar' }).owner?.person}
      onSearch={(next) => void navigate({ search: keepRate(next) })}
    />
  )
}
