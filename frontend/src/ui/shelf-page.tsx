import { useLoaderData, useNavigate } from '@tanstack/react-router'
import {
  keepRate,
  releasesOf,
  type ReleasesHighlight,
} from '#/content/explore-search'
import { useState, type ComponentProps, lazy } from 'react'
import { CalendarRoute, ReleaseViews } from './episode-calendar'
import { TextField } from './ds/field'
import { FilmIdentity, Shelf, type Film } from '@filmes/finder/screens'
import { FilmCard, MarkedCards } from './home'
import type { CardMarks, CardSends } from './card-marks'
import { CardMenu } from './ds/card-menu'
import { AppLink } from './ds/button'
import {
  listOf,
  RELEASE_MINIMUMS,
  releasesHref,
  type ReleasesSearch,
  tmdbTitleUrl,
  releasesSearch,
} from '#/content/paths'
import type { ShelfFilm } from '#/platform/sessions'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/notice'
import { LoadMore, VirtualGrid, type GridColumns } from './ds/virtual-grid'
import { cardLabel } from '@filmes/finder/home'
import { starsAmount, starsText } from '@filmes/finder/stars'
import { titleFacts } from '@filmes/finder/title-facts'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { FinderCardSkeleton } from './ds/finder-card-skeleton'
import { SkeletonText } from './ds/skeleton'
import { type MorePages, SocialPage } from './feed'
import { SHELVES } from './home-setup'
import type { ReleasesPage } from '#/platform/open-releases'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { usePosterImage } from './poster-grid'
import { FilmSheetHost, GalleryPoster } from './gallery'
import { QuickMenu, type Choice } from './gallery-filters'
import { ListFilterControls, TriToggle } from './list-filters'
import type { Release } from '@filmes/engine'
import { shortDate } from './dates'
import { readReleases } from '#/content/gallery'
import {
  DisplayButton,
  ExploreHeader,
  FiltersButton,
  HighlightChips,
  ListKindChips,
  GridRateLink,
} from './explore-header'
import { useVisitorSignIn } from './visitor-sign-in'
import type { Group } from '@filmes/finder/discovery'
import { GALLERY_KINDS, KIND_WORDS } from '@filmes/finder/kind-choices'
import {
  AT_TMDB,
  CINEMA,
  placeOf,
  releaseSections,
  type ReleaseSection,
} from '@filmes/finder/release-list'
import { releaseTitleKind } from '@filmes/engine/title-word'

// A shelf's own page (#1479): `/prateleiras/<slug>`, where "Ver todos" of a Hoje row leads. Every film the shelf
// keeps (up to 100), in her taste order (the Recomendação's), as a grid of posters that grows as it scrolls, as the
// Galeria's (#894): the next page comes when its end nears the screen, and "Mais filmes" at the foot asks for it by
// hand. The way back is Hoje, and the bar marks Hoje's tab.

/** The grid's columns, as its classes lay them out. */
const COLUMNS: GridColumns = [
  { from: 0, count: 2 },
  { from: 560, count: 4 },
]

/** A row of cards before it is measured: the 2:3 poster and its lines. */
const POSTER_ROW = 250

/** The pages read so far, as one. */
type ShelfScreenPage = {
  readonly title: string
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
  readonly next: number | null
}

/** The shelf's own page (#1479). */
const SHELF_PAGE = {
  back: 'Início',
  lead: (total: number) =>
    total === 1
      ? '1 título, na ordem do seu gosto.'
      : `${total} títulos, na ordem do seu gosto.`,
  grid: (title: string) => `Títulos de ${title}`,
  pages: {
    more: 'Mais títulos',
    loading: 'Trazendo mais títulos…',
    failed: SHELVES.moreFailed,
  },
  unknown: {
    title: 'Esta Prateleira não está aqui hoje',
    lead: 'As Prateleiras de Clima mudam com as suas Sessões. As de hoje estão no Início.',
    home: 'Ver as Prateleiras',
  },
}

const BACK = { href: '/', label: SHELF_PAGE.back }

export function ShelfScreen({
  page,
  more,
  sends,
}: {
  page: ShelfScreenPage
  /** What the cards post (#2968). */
  sends?: CardSends
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
}) {
  const hasMore = page.next !== null && more !== undefined
  const auto = hasMore && !more.failed ? more.more : undefined
  return (
    <SocialPage
      title={page.title}
      lead={SHELF_PAGE.lead(page.total)}
      back={BACK}
    >
      <MarkedCards sends={sends}>
        <Shelf
          films={page.films}
          grid={(films, render) => (
            <VirtualGrid
              items={films}
              keyOf={(film) => film.id}
              columns={COLUMNS}
              estimateRow={POSTER_ROW}
              onEnd={auto}
              label={SHELF_PAGE.grid(page.title)}
              ordered
              className="grid grid-cols-2 gap-x-3 gap-y-5 min-[560px]:grid-cols-4"
              renderItem={render}
            />
          )}
          card={(film, priority) => (
            <FilmCard film={film} priority={priority} />
          )}
        />
      </MarkedCards>
      {hasMore && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          words={SHELF_PAGE.pages}
          onMore={more.more}
        />
      )}
    </SocialPage>
  )
}

/** While the first page comes: the title's bar and the cards' shape. */
export function ShelfSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="45%" />} back={BACK} busy>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <FinderCardSkeleton key={n} />
        ))}
      </div>
    </SocialPage>
  )
}

/** A shelf she has none of today: her Climas change with her Sessões. */
export function UnknownShelf() {
  const { unknown } = SHELF_PAGE
  return (
    <SocialPage title={unknown.title} back={BACK}>
      <EmptyState
        icon="film"
        title={unknown.title}
        action={
          <AppLink href="/" className={buttonClass({ variant: 'secondary' })}>
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </SocialPage>
  )
}

const RELEASES = {
  search: 'Buscar pelo título em português ou original',
  placeholder: 'Buscar lançamentos',
  noMatch: 'Nenhum lançamento encontrado. Tente outro título.',
  /** Ordenar's choices (#1543). */
  sort: {
    popularidade: 'Popularidade',
    data: 'Data',
    nota: 'Nota prevista',
  },
  /** The filter row (#1543). */
  filters: {
    genre: 'Gênero',
    where: 'Onde assistir',
    cinema: CINEMA,
    justWatch: 'dados: JustWatch',
    predicted: 'Nota prevista',
    any: 'Tanto faz',
    atLeast: (n: number) => `${starsAmount(n)} ou mais`,
    predictedChip: (n: number) => `Prevista ${starsText(n)}+ estrelas`,
    lists: 'Listas',
    list: 'Na minha lista',
    seenAny: 'Tanto faz',
    seenYes: 'Já vi',
    seenNo: 'Não vi',
  },
  /** With Na minha lista, Já vi or Nota prevista mínima on (#1543). */
  outside: (n: number) =>
    n === 1
      ? '1 título fora do Catálogo ficou de fora: não sabemos se você o viu nem a sua Nota prevista.'
      : `${n} títulos fora do Catálogo ficaram de fora: não sabemos se você os viu nem a sua Nota prevista.`,
  /** The filters left nothing. */
  filteredEmpty: 'Nenhum lançamento com esses filtros',
  filteredEmptyHint: 'Tire um filtro ou troque os outros.',
  clearFilters: 'Tirar os filtros',
  kinds: 'Tipo',
  noSourceTitle: 'O TMDB não respondeu',
  noSource:
    'Os lançamentos vêm do TMDB, que não respondeu agora. Tente de novo daqui a pouco.',
  failed: 'Não deu para carregar os lançamentos agora',
  failedHint: 'Tente de novo daqui a pouco.',
} as const

// The Lançamentos' filter row (#1543): Gênero (TMDB's genres of the window's releases), Onde assistir (Cinema, or one
// of the services of the Galeria's row), Nota prevista mínima, Na minha lista, Já vi as the toggle triplo, and
// Ordenar (Data, Nota prevista). The same chips and menus as Explorar's Catálogo; every choice is a link to the page
// with it, and with `go` a tap stays on the page.

type Go = (next: ReleasesSearch) => void

/** The query with one value set, or dropped when it is `undefined`. */
function withValue<K extends keyof ReleasesSearch>(
  search: ReleasesSearch,
  key: K,
  value: ReleasesSearch[K] | undefined,
): ReleasesSearch {
  const { [key]: _gone, ...rest } = search
  return value === undefined ? rest : { ...rest, [key]: value }
}

/** The query with `value` turned on or off in a comma list field. */
function toggled(
  search: ReleasesSearch,
  key: 'genero' | 'onde',
  value: string,
): ReleasesSearch {
  const now = listOf(search[key])
  const next = now.includes(value)
    ? now.filter((v) => v !== value)
    : [...now, value]
  return withValue(search, key, next.length === 0 ? undefined : next.join(','))
}

const listChoices = (
  search: ReleasesSearch,
  key: 'genero' | 'onde',
  values: ReadonlyArray<{ value: string; label: string }>,
): Choice<ReleasesSearch>[] => {
  const on = new Set(listOf(search[key]))
  return values.map(({ value, label }) => ({
    key: value,
    label,
    on: on.has(value),
    next: toggled(search, key, value),
  }))
}

/** Na minha lista: a chip that is a link, on or off. */
function ListChip({ search, go }: { search: ReleasesSearch; go?: Go }) {
  const on = search.lista === 'sim'
  const next = withValue(search, 'lista', on ? undefined : 'sim')
  return (
    <AppLink
      href={releasesHref(next)}
      aria-current={on ? 'true' : undefined}
      onClick={
        go &&
        ((event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          go(next)
        })
      }
      className={cx(
        'inline-flex min-h-11 items-center gap-1 rounded-sm border-(length:--border-width-stroke) px-3 font-ui text-control-s no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        on
          ? 'border-brand-ink bg-brand-tint text-brand-ink'
          : 'border-line-strong bg-raised text-fg hover:border-fg',
      )}
    >
      {on && <Icon name="check" size={16} />}
      {RELEASES.filters.list}
    </AppLink>
  )
}

/** The Lançamentos' quick filters in Explorar's chip row (#2715): Gênero
 * and, for a Dono, the filters about her. A visitor (#2062) has the
 * genres alone. */
function ReleasesFilters({
  page,
  search,
  go,
  visitor,
}: {
  page: Pick<ReleasesPage, 'genres' | 'services'>
  search: ReleasesSearch
  go?: Go
  visitor: boolean
}) {
  return (
    <>
      <QuickMenu
        name={RELEASES.filters.genre}
        single={false}
        choices={listChoices(
          search,
          'genero',
          page.genres.map((genre) => ({ value: genre, label: genre })),
        )}
        go={go}
        hrefOf={releasesHref}
      />
      {!visitor && <OwnerFilters page={page} search={search} go={go} />}
    </>
  )
}

/** The filters about the Dono: Onde assistir (her Casa's services), Nota
 * prevista mínima, Na minha lista and Já vi. */
function OwnerFilters({
  page,
  search,
  go,
}: {
  page: Pick<ReleasesPage, 'services'>
  search: ReleasesSearch
  go?: Go
}) {
  const where = [
    { value: 'cinema', label: RELEASES.filters.cinema },
    ...page.services.map((s) => ({ value: String(s.id), label: s.name })),
  ]
  const servicesOf = new Map(page.services.map((s) => [String(s.id), s]))
  const seen = (
    [
      [undefined, RELEASES.filters.seenAny],
      ['sim', RELEASES.filters.seenYes],
      ['nao', RELEASES.filters.seenNo],
    ] as const
  ).map(([value, label]) => ({
    key: value ?? 'tanto-faz',
    label,
    current: search.visto === value,
    next: withValue(search, 'visto', value),
  }))
  return (
    <>
      <QuickMenu
        name={RELEASES.filters.where}
        single={false}
        choices={listChoices(search, 'onde', where).map((choice) => {
          const service = servicesOf.get(choice.key)
          return service === undefined
            ? choice
            : { ...choice, logo: { name: service.name, logo: service.logo } }
        })}
        go={go}
        hrefOf={releasesHref}
        foot={RELEASES.filters.justWatch}
      />
      <QuickMenu
        name={RELEASES.filters.predicted}
        single
        choices={[
          {
            key: 'todas',
            label: RELEASES.filters.any,
            on: search.prevista === undefined,
            next: withValue(search, 'prevista', undefined),
          },
          ...RELEASE_MINIMUMS.map((n) => ({
            key: String(n),
            label: RELEASES.filters.atLeast(n),
            chip: RELEASES.filters.predictedChip(n),
            on: search.prevista === n,
            next: withValue(search, 'prevista', n),
          })),
        ]}
        go={go}
        hrefOf={releasesHref}
      />
      <ListChip search={search} go={go} />
      <TriToggle
        label={RELEASES.filters.seenYes}
        options={seen.map(({ next, ...option }) => ({
          ...option,
          href: releasesHref(next),
        }))}
        go={
          go &&
          ((key) => {
            const choice = seen.find((s) => s.key === key)
            if (choice) go(choice.next)
          })
        }
      />
    </>
  )
}

/** How many of the Lançamentos' filters are on: each value of a list, and
 * each of the others; the order is none, nor the kinds, as in Explorar. */
const releasesOn = (search: ReleasesSearch) =>
  Object.entries(search).flatMap(([name, value]) =>
    name === 'ordem' || name in NO_KINDS ? [] : String(value).split(','),
  ).length

const countReleases = async (search: ReleasesSearch) =>
  (await readReleases({ data: search }))?.items.length ?? null

/** The address's kinds, which are no filter to count. */
const NO_KINDS = { tipo: undefined, 'sem-tipo': undefined }

const NO_LISTS = { listOf: () => ({}), groups: () => [] }

/** The Lançamentos' filters as Filtros takes them (#3176): the ones of the
 * row, which only take titles in. */
function releaseGroups(
  { genres, services }: Pick<ReleasesPage, 'genres' | 'services'>,
  visitor: boolean,
): Group[] {
  const words = RELEASES.filters
  const kinds = {
    key: 'tipo',
    exclude: 'sem-tipo',
    title: RELEASES.kinds,
    options: GALLERY_KINDS.map((value) => ({
      value,
      label: KIND_WORDS[value],
    })),
  }
  const genre = {
    key: 'genero',
    title: words.genre,
    many: true,
    options: genres.map((value) => ({ value, label: value })),
  }
  if (visitor) return [kinds, genre]
  return [
    kinds,
    genre,
    {
      key: 'onde',
      title: words.where,
      many: true,
      options: [
        { value: 'cinema', label: words.cinema },
        ...services.map((s) => ({ value: String(s.id), label: s.name })),
      ],
    },
    {
      key: 'prevista',
      title: words.predicted,
      options: RELEASE_MINIMUMS.map((n) => ({
        value: String(n),
        label: words.atLeast(n),
      })),
    },
    {
      key: 'lista',
      title: words.lists,
      options: [{ value: 'sim', label: words.list }],
    },
    {
      key: 'visto',
      title: words.seenYes,
      options: [
        { value: 'sim', label: words.seenYes },
        { value: 'nao', label: words.seenNo },
      ],
    },
  ]
}

/** Filtros (#3176), read when she first opens it. */
const ReleasesPanel = lazy(async () => ({
  default: (await import('./filter-panel')).ReleasesPanel<ReleasesSearch>,
}))

/** The Lançamentos' orders: a visitor's has no Nota prevista (#2062). */
const ORDERS = ['popularidade', 'data', 'nota'] as const
const VISITOR_ORDERS = ['popularidade', 'data'] as const

function ReleasesDisplay({
  search,
  go,
  orders,
}: {
  search: ReleasesSearch
  go?: Go
  orders: ReadonlyArray<(typeof ORDERS)[number]>
}) {
  const order = search.ordem ?? 'popularidade'
  return (
    <DisplayButton
      choices={orders.map((value) => ({
        key: value,
        label: RELEASES.sort[value],
        on: value === order,
        next: withValue(
          search,
          'ordem',
          value === 'popularidade' ? undefined : value,
        ),
      }))}
      go={go}
      hrefOf={releasesHref}
    />
  )
}

// The Lançamentos page (#641): what has opened (on Today or before) and what is coming, films and shows (#4084), each one
// grid of posters in the engine's order: TMDB's popularity, the most popular first (#1971; before, the oldest date
// first, and a film opening today was the last of 132 posters). `?ordem=data` is the dates' order (#931) and
// `?ordem=nota` the Nota prevista's. Each card says its date where the year goes, the Brazilian one for the most
// popular, where it opens, and the chosen second name, and the search matches either title.
// A title the Catálogo has opens its film sheet (#2458) and carries the Dono's Nota prevista in the aisle light; one it does not is a
// card with no link and TMDB's credit under it. Redrawn on the design system's poster cards in #992. Over the
// sections, the filter row of #1543, with the order in Ordenar beside the search (#2942); a line says how many films outside the
// Catálogo a filter about her left out.

function OutsideCard(props: ComponentProps<typeof FinderCard>) {
  return <FinderCard {...props} sizes={usePosterImage()} />
}

function releaseItem(
  item: ReleasesPage['items'][number],
  year: number,
  n: number,
  first: boolean,
) {
  const date = shortDate(item.date, year)
  const place = placeOf(item)
  const key = `${item.kind}-${item.tmdbId}`
  if (item.film)
    return (
      <li key={key}>
        <GalleryPoster
          film={item.film}
          n={n}
          date={date}
          place={place}
          season={item.season}
        />
      </li>
    )
  // Out of the Catálogo: the same card, with no link (#2718).
  const card = (
    <>
      <OutsideCard
        film={{
          id: String(item.tmdbId),
          title: item.title,
          secondTitle: item.secondTitle,
          poster: item.poster,
        }}
        priority={first}
        release={{ date, place }}
      />
      <span className="sr-only">
        {[item.title, item.secondTitle, date, place].filter(Boolean).join(', ')}
      </span>
    </>
  )
  return (
    <li key={key} className="flex flex-col">
      {card}
      <AppLink
        href={tmdbTitleUrl(item.tmdbId, releaseTitleKind(item.kind))}
        aria-label={AT_TMDB.label(item.title)}
        className="inline-flex min-h-11 items-center self-start font-ui text-caption text-brand-ink underline underline-offset-4"
      >
        {AT_TMDB.link}
      </AppLink>
    </li>
  )
}

function ReleaseSectionList({
  section: { key, title, count, empty, items },
  year,
}: {
  section: ReleaseSection<ReleasesPage['items'][number]>
  year: number
}) {
  const id = `lancamentos-${key}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 font-ui">
      <div className="flex items-baseline gap-2">
        <h2 id={id} className="text-title-m text-fg">
          {title}
        </h2>
        {count === undefined ? null : (
          <span className="text-caption text-fg-2 tabular-nums">{count}</span>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-body-m text-fg-2">{empty}</p>
      ) : (
        <ul className="poster-grid relative">
          {items.map((item, i) =>
            releaseItem(item, year, i + 1, key !== 'coming' && i < 3),
          )}
        </ul>
      )}
    </section>
  )
}

/** Whether the query turns a filter on; the order is none. */
const filtered = (search: ReleasesSearch) =>
  Object.keys(search).some((key) => key !== 'ordem')

const titleKey = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

function matchesTitle(item: Release, key: string) {
  return (
    titleKey(item.title).includes(key) ||
    titleKey(item.secondTitle ?? '').includes(key) ||
    titleKey(item.originalTitle ?? '').includes(key)
  )
}

function ReleaseResults({
  page,
  search,
  query,
}: {
  page: ReleasesPage
  search: ReleasesSearch
  query: string
}) {
  const key = titleKey(query)
  const matches = key
    ? page.items.filter((item) => matchesTitle(item, key))
    : page.items
  if (key && !matches.length)
    return (
      <p role="status" className="text-body-m text-fg-2">
        {RELEASES.noMatch}
      </p>
    )
  const year = Number(page.today.slice(0, 4))
  return releaseSections(matches, page.today, search)
    .filter((section) => !key || section.items.length > 0)
    .map((section) => (
      <ReleaseSectionList key={section.key} section={section} year={year} />
    ))
}

function ReleasesBody({
  page,
  search,
  go,
  query,
}: {
  page: ReleasesPage
  search: ReleasesSearch
  go?: (next: ReleasesSearch) => void
  /** The title search of the header's box. */
  query: string
}) {
  if (page.items.length === 0 && page.warnings.length > 0)
    return (
      <div role="alert">
        <EmptyState icon="alert" title={RELEASES.noSourceTitle}>
          {RELEASES.noSource}
        </EmptyState>
      </div>
    )
  return (
    <>
      {page.outside !== undefined && page.outside > 0 && (
        <p role="status" className="text-caption text-fg-2">
          {RELEASES.outside(page.outside)}
        </p>
      )}
      {page.items.length === 0 && filtered(search) ? (
        <FilteredEmpty search={search} go={go} />
      ) : (
        <ReleaseResults page={page} search={search} query={query} />
      )}
    </>
  )
}

/** No title passed the filters: "Tirar os filtros" keeps the order. */
function FilteredEmpty({
  search,
  go,
}: {
  search: ReleasesSearch
  go?: (next: ReleasesSearch) => void
}) {
  return (
    <EmptyState
      icon="filter"
      title={RELEASES.filteredEmpty}
      action={
        <AppLink
          href={releasesHref(
            search.ordem === undefined ? {} : { ordem: search.ordem },
          )}
          onClick={
            go &&
            ((event) => {
              event.preventDefault()
              go(search.ordem === undefined ? {} : { ordem: search.ordem })
            })
          }
          className={buttonClass({ variant: 'secondary' })}
        >
          {RELEASES.clearFilters}
        </AppLink>
      }
    >
      {RELEASES.filteredEmptyHint}
    </EmptyState>
  )
}

/** The Lançamentos as a Destaque of Explorar (#2715): under its header,
 * the box searching their titles, their own Filtros, the kinds over them (#4084), the
 * Destaques with Lançamentos on and their filters, Ordenar beside the box; then what
 * has opened and what is coming. */
export function Releases({
  page,
  search = {},
  onSearch,
  arrivals = false,
}: {
  page: ReleasesPage | null
  /** The order and the filters of the address (#1543). */
  search?: ReleasesSearch
  /** Goes to the page of `next` in place. */
  onSearch?: (next: ReleasesSearch) => void
  /** One of her Casas has Serviços: Chegou is a Destaque (#1419). */
  arrivals?: boolean
}) {
  const [query, setQuery] = useState('')
  // A visitor (#2062) has the kinds, the genres and the order alone.
  const visitor = useVisitorSignIn() !== null
  return (
    <>
      <ListFilterControls
        {...NO_LISTS}
        applied={search}
        withList={(value) => value}
        onApply={(next) => onSearch?.(next)}
        panel={(opening) => (
          <ReleasesPanel
            {...opening}
            search={search}
            groups={page ? releaseGroups(page, visitor) : []}
            read={releasesSearch}
            count={countReleases}
            onApply={(next) => onSearch?.(next)}
          />
        )}
        opener={(open) => (
          <ExploreHeader
            search={
              <>
                <search className="min-w-0 flex-1">
                  <TextField
                    type="search"
                    label={RELEASES.search}
                    hideLabel
                    placeholder={RELEASES.placeholder}
                    icon="search"
                    autoComplete="off"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                </search>
                <FiltersButton on={releasesOn(search)} onOpen={() => open()} />
                <ReleasesDisplay
                  search={search}
                  go={onSearch}
                  orders={visitor ? VISITOR_ORDERS : ORDERS}
                />
              </>
            }
            rate={<GridRateLink />}
            row={{
              kinds: (
                <ListKindChips
                  search={search}
                  hrefOf={releasesHref}
                  go={onSearch}
                />
              ),
              highlights: (
                <HighlightChips current="lancamentos" arrivals={arrivals} />
              ),
              quick: page && (
                <ReleasesFilters
                  page={page}
                  search={search}
                  go={onSearch}
                  visitor={visitor}
                />
              ),
            }}
          />
        )}
      />
      <ReleaseViews
        search={search}
        today={page?.today}
        animeCalendar={page?.animeCalendar}
      />
      {page === null ? (
        <div role="alert">
          <EmptyState icon="alert" title={RELEASES.failed}>
            {RELEASES.failedHint}
          </EmptyState>
        </div>
      ) : (
        <ReleasesBody page={page} search={search} go={onSearch} query={query} />
      )}
    </>
  )
}

export function ProfileFilm({ item }: { item: Film }) {
  return (
    <>
      <div className="flex gap-4">
        <div className="w-1/3 max-w-56">
          <FinderCard film={item} priority caption={false} />
        </div>
        <FilmIdentity
          heading="h1"
          film={{
            title: item.title,
            secondTitle: item.secondTitle,
            // The phone's and the TV's line (#2101).
            facts: [titleFacts(item), item.genres?.join(', ')]
              .filter(Boolean)
              .join(' · '),
          }}
        />
      </div>
      {item.kind !== 'show' && item.synopsis && (
        <p className="line-clamp-5">{item.synopsis}</p>
      )}
    </>
  )
}

/** A card of `/perfis`, with the menu of the one who chooses. */
function ProfileCard({
  film,
  href,
  priority,
  marks,
}: {
  film: Film
  href: string
  priority: boolean
  marks?: CardMarks
}) {
  const card = marks?.film(film) ?? film
  return (
    <CardMenu
      film={card}
      row="explorar"
      href={href}
      playHref={href + '&continuar=sim'}
      marks={marks?.menu(film)}
    >
      <a
        data-reload
        href={href}
        aria-label={cardLabel(card)}
        className={CARD_LINK}
      >
        <FinderCard menu film={card} priority={priority} />
      </a>
    </CardMenu>
  )
}

export function ProfileShelf({
  films,
  href,
  rate,
  marks,
}: {
  /** What the one who chooses says of the cards (#2968). */
  marks?: CardMarks
  rate?: (film: Film) => void
  films: readonly Film[]
  href?: (id: string) => string
}) {
  return (
    <Shelf
      films={films}
      grid={(films, render) => (
        <ol className="poster-grid">
          {films.map((f, i) => (
            <li key={f.id}>{render(f, i)}</li>
          ))}
        </ol>
      )}
      card={(f, priority) =>
        rate ? (
          <button
            type="button"
            className="w-full text-left"
            onClick={() => rate(f)}
            aria-label={cardLabel(f)}
          >
            <FinderCard film={f} priority={priority} />
          </button>
        ) : href ? (
          <ProfileCard
            film={f}
            href={href(f.id)}
            priority={priority}
            marks={marks}
          />
        ) : (
          <FilmCard film={f} priority={priority} />
        )
      }
    />
  )
}

/** The Lançamentos under Explorar's header (#2715). */
export function ReleasesRoute({
  search,
  sends,
}: {
  search: ReleasesHighlight
  sends?: CardSends
}) {
  const { releases, arrivals } = useLoaderData({ from: '/explorar' })
  const navigate = useNavigate({ from: '/explorar' })
  const [selected, select] = useState<{ show: string; season?: number }>()
  if (search.vista)
    return (
      <FilmSheetHost
        sends={sends}
        kind="show"
        season={() => selected?.season}
        sheet={{
          film: selected?.show,
          onOpen: (show) => select({ show }),
          onClose: () => select(undefined),
        }}
      >
        <CalendarRoute
          header={(views) => (
            <ExploreHeader
              search={views}
              row={{
                highlights: (
                  <HighlightChips current="lancamentos" arrivals={arrivals} />
                ),
              }}
            />
          )}
          search={releasesOf(search)}
          open={(show, season) => select({ show, season })}
        />
      </FilmSheetHost>
    )
  // A title is there once, as a premiere or as a season.
  const itemOf = (id: string) =>
    releases?.items.find((item) => item.filmId === id)
  return (
    <FilmSheetHost
      sends={sends}
      kind={(id) => releaseTitleKind(itemOf(id)?.kind ?? 'film')}
      season={(id) => itemOf(id)?.season}
    >
      <Releases
        page={releases}
        search={releasesOf(search)}
        arrivals={arrivals}
        onSearch={(next) =>
          void navigate({
            search: keepRate({ destaque: 'lancamentos', ...next }),
          })
        }
      />
    </FilmSheetHost>
  )
}
