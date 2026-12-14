import { AppLink } from '#/ui/app-link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RATING_MODE_PATH, ratingModeHref } from '#/content/gallery-rating'
import {
  filtersOn,
  galleryHref,
  gallerySearch,
  searchOnly,
  type GallerySearch,
} from '#/content/gallery-search'
import type { NominationSession } from '#/content/gallery-nominate'
import type { GalleryView } from '#/platform/gallery'
import { GalleryFilterBar } from './gallery-filter-bar'
import { GallerySortMenu } from './gallery-quick-filters'
import { GalleryShelves } from './gallery-shelves'
import { GalleryTitleSearch } from './gallery-title-search'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { GALLERY } from './gallery.copy'
import { ExploreTabs } from './explore-tabs'
import {
  useNominations,
  type Nominations,
  type SendNominate,
} from './gallery-nominate'
import { FilmSheetHost } from './film-view-sheet'
import { GalleryPoster, SeenSheet } from './gallery-poster'
import { useSeenMarks, type SeenMarks, type SendSeen } from './gallery-seen'
import {
  useWatchlistMarks,
  type SendWatchlist,
  type WatchlistMarks,
} from './gallery-watchlist'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { LoadMore } from './ds/load-more'
import { PosterCardSkeleton } from './ds/poster-card'
import { SkeletonText } from './ds/skeleton'
import { SegmentedLinks } from './ds/segmented-links'
import { useHydrated } from './kit/mutation-submit'
import type { MorePages } from './kit/more-button'
import { VirtualGrid, type GridColumns } from './kit/virtual-grid'

// Explorar is the Galeria (#556, map #452; #1478): the whole Catálogo as
// a grid of tapes, each opening the film's sheet (#990), under Explorar's
// tabs (Catálogo, Lançamentos, Chegou). On top, the title search, which
// adds to the filters, and Filmes · Séries beside it (on the phone too,
// #1599, with the phone's tighter gaps, so the first poster sits in the
// first half of a 390×844 screen); then the Destaques, a row of chips; then the bar that sticks to
// the top, with Mais filtros first and the five quick filters, one row
// that scrolls sideways on the phone (#1558), and the chips of what is
// on. Ordenar (#1543) sits beside the count, so the first posters come up
// on a phone's first screen. The filters live in the address, so a filtered
// Galeria is a link, and a change applies at once. Over the covers, the
// people the search finds; beside the count, Dar notas, and under the
// Nota prevista order, which films it ranks. The grid grows
// as it scrolls (#894): the next page comes when its end nears the
// screen, and only the rows near the screen are drawn. "Mais filmes" at
// the foot asks for the page by hand, by keyboard, and puts the focus on
// its first poster. A change of filters keeps the page (#1040): while the
// new list comes, the count and the grid are skeletons, and the rest
// stays. The bar that sticks takes the whole width, on the canvas, so the
// posters pass under it.

/** The words of the page's kind: films or Séries de TV (#531). */
const wordsOf = (search: GallerySearch) =>
  search.tipo === 'serie'
    ? {
        list: GALLERY.shows,
        more: GALLERY.moreShows,
        empty: GALLERY.showsEmpty,
        emptyHint: GALLERY.showsEmptyHint,
      }
    : {
        list: GALLERY.films,
        more: GALLERY.more,
        empty: GALLERY.empty,
        emptyHint: GALLERY.emptyHint,
      }

/** The query with only its kind: the plain Galeria of that kind. */
const kindOnly = (search: GallerySearch): { tipo?: 'serie' } =>
  search.tipo === undefined ? {} : { tipo: search.tipo }

/** The anchor of the `n`th poster, from 1: the focus after "Mais filmes". */
const posterAnchor = (n: number) => `filme-${n}`

/** The grid's columns, as its classes lay them out. */
const COLUMNS: GridColumns = [
  { from: 0, count: 3 },
  { from: 560, count: 4 },
  { from: 1040, count: 5 },
]

/** A row of cards before it is measured: the 2:3 poster, its lines and
 * the row of actions. */
const POSTER_ROW = 270

/** "Mais filmes" (or "Mais séries", `more`), or "Procurar mais" when the
 * streaming filter stopped at the reach before the page was full (#559). */
const moreWords = (stopped: boolean, more: string) => ({
  more: stopped ? GALLERY.lookMore : more,
  loading: GALLERY.loadingMore,
  failed: GALLERY.moreFailed,
  retry: GALLERY.retry,
})

type GridProps = {
  films: GalleryView['films']
  /** "Filmes" or "Séries". */
  label: string
  seen: SeenMarks
  lists: WatchlistMarks
  /** The script is on and can post a Já vi, a "Quero ver" and an
   * Indicação. */
  live: {
    readonly seen: boolean
    readonly list: boolean
    readonly nominate: boolean
  }
  /** Her open Sessions (#567); none, no Indicação rows. */
  sessions: ReadonlyArray<NominationSession> | undefined
  nominations: Nominations
  /** The poster whose link takes the focus once it is on the page: the
   * first one "Mais filmes" added. */
  focusOn: number | null
  /** The end of the grid nears the screen. */
  onEnd?: () => void
}

/** The poster "Mais filmes" asked for, once: the virtual grid draws its
 * row a frame or two after the page arrives, so wait for it (#1041). */
function useFocusPoster(films: readonly unknown[], focusOn: number | null) {
  const focused = useRef<number | null>(null)
  useEffect(() => {
    if (focusOn === null || focused.current === focusOn) return
    if (focusOn > films.length) return
    let frame = 0
    const tries = { left: 60 }
    const attempt = () => {
      const target = document.querySelector<HTMLElement>(
        `#${posterAnchor(focusOn)} a`,
      )
      if (target) {
        focused.current = focusOn
        target.focus()
      } else if (tries.left-- > 0) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [films, focusOn])
}

function Grid({
  films,
  label,
  focusOn,
  onEnd,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: GridProps) {
  useFocusPoster(films, focusOn)
  return (
    <VirtualGrid
      items={films}
      keyOf={(film) => film.id}
      columns={COLUMNS}
      estimateRow={POSTER_ROW}
      onEnd={onEnd}
      label={label}
      className="relative grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
      renderItem={(film, i) => (
        <GalleryPoster
          film={film}
          n={i + 1}
          anchor={posterAnchor(i + 1)}
          mark={seen.markOf(film)}
          open={seen.open?.id === film.id}
          list={lists.listOf(film)}
          onSeen={live.seen ? () => seen.setOpen(film) : undefined}
          onList={live.list ? () => void lists.toggle(film) : undefined}
          nominate={
            sessions && {
              sessions,
              onNominate: live.nominate
                ? (session) => void nominations.nominate(film, session)
                : undefined,
            }
          }
          onUndo={
            seen.undoOf(film).length > 0
              ? () => void seen.undo(film)
              : undefined
          }
        />
      )}
    />
  )
}

/** A link that, with the JavaScript (`go`), goes there without loading
 * the page again. */
function GoLink({
  href,
  go,
  className,
  children,
}: {
  href: string
  go?: () => void
  className: string
  children: ReactNode
}) {
  return (
    <AppLink
      href={href}
      onClick={
        go &&
        ((event) => {
          event.preventDefault()
          go()
        })
      }
      className={className}
    >
      {children}
    </AppLink>
  )
}

/** Under a streaming service the total is unknown (#559). */
function SortCaption({
  gallery,
  search,
}: {
  gallery: GalleryView
  search: GallerySearch
}) {
  const { streaming } = gallery
  const order = search.ordem ?? 'votos'
  const caption = [
    streaming && GALLERY.looked(streaming.looked, order),
    order === 'prevista' &&
      (gallery.computing === true
        ? GALLERY.predictedComputing
        : GALLERY.predictedRated),
    order === 'nota' &&
      (search.votos === undefined
        ? GALLERY.ratingFloor(gallery.options.topRated.minVotes)
        : GALLERY.ratingOrder),
  ]
    .filter(Boolean)
    .join('. ')
  return caption ? (
    <p aria-live="polite" className="font-ui text-caption text-fg-2">
      {caption}
    </p>
  ) : null
}

/** What the engine said about the filters: the streaming one off. */
function Warnings({ warnings }: { warnings: ReadonlyArray<string> }) {
  if (warnings.length === 0) return null
  return (
    <p role="status" className="font-ui text-caption text-fg-2">
      {warnings.join(' ')}
    </p>
  )
}

/** No film on the page, and the way back to the whole Galeria of its
 * kind; under a streaming service that stopped at the reach, none found
 * yet. */
function Empty({
  search,
  stopped,
  go,
}: {
  search: GallerySearch
  stopped: boolean
  go?: (next: GallerySearch) => void
}) {
  const words = wordsOf(search)
  // A search with filters on, nothing left: the search alone (#1478).
  const searched = search.q !== undefined && filtersOn(search) > 0 && !stopped
  const target = searched ? searchOnly(search) : kindOnly(search)
  return (
    <EmptyState
      icon={searched ? 'search' : 'filter'}
      title={
        stopped
          ? GALLERY.emptySoFar
          : searched
            ? GALLERY.searchEmpty(search.q ?? '')
            : words.empty
      }
      action={
        <GoLink
          href={galleryHref(target)}
          go={go && (() => go(target))}
          className={buttonClass({ variant: 'secondary' })}
        >
          {searched ? GALLERY.searchWithoutFilters : GALLERY.clear}
        </GoLink>
      }
    >
      {stopped
        ? GALLERY.emptySoFarHint
        : searched
          ? GALLERY.searchEmptyHint
          : words.emptyHint}
    </EmptyState>
  )
}

/** The people the title search finds (#1478), each a link to her page
 * with her main role, in a small row over the covers. */
function PeopleRow({ people }: { people: GalleryView['people'] }) {
  if (people === undefined || people.length === 0) return null
  return (
    <nav aria-label={GALLERY.people} className="-mx-4 overflow-x-auto px-4">
      <ul className="flex gap-2">
        {people.map((person) => (
          <li key={person.id} className="shrink-0">
            <AppLink
              href={`/nome/${person.id}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 text-control-s text-fg no-underline hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="font-bold">{person.name}</span>
              <span className="text-fg-2">
                {CATALOG_SEARCH.links[person.role]}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Dar notas (#1478): the rating mode of the same filters. */
function RateLink({ search }: { search: GallerySearch }) {
  const { visto: _v, ...filters } = search
  return (
    <AppLink
      href={ratingModeHref(filters, RATING_MODE_PATH)}
      className="inline-flex min-h-11 shrink-0 items-center text-control-s text-brand-ink underline underline-offset-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      {GALLERY.rate}
    </AppLink>
  )
}

function Unavailable({ arrivals }: { arrivals: boolean }) {
  return (
    <Page>
      <ExploreTabs current="catalog" arrivals={arrivals} />
      <EmptyState icon="alert" title={GALLERY.unavailable}>
        {GALLERY.unavailableHint}
      </EmptyState>
    </Page>
  )
}

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-3 px-4 pt-2 pb-10 min-[560px]:gap-4 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

/** What the posters post, and whether the script is on to post it. */
function usePosterActions(
  sendSeen: SendSeen | undefined,
  sendWatchlist: SendWatchlist | undefined,
  sendNominate: SendNominate | undefined,
) {
  const hydrated = useHydrated()
  return {
    live: {
      seen: hydrated && sendSeen !== undefined,
      list: hydrated && sendWatchlist !== undefined,
      nominate: hydrated && sendNominate !== undefined,
    },
    seen: useSeenMarks(sendSeen),
    lists: useWatchlistMarks(sendWatchlist),
    nominations: useNominations(sendNominate),
  }
}

/** The foot of the screen: the open poster's strip, and the last post's
 * refusal or the Indicação's reply. */
function Sheet({
  seen,
  lists,
  nominations,
}: {
  seen: SeenMarks
  lists: WatchlistMarks
  nominations: Nominations
}) {
  const status =
    (seen.refused && GALLERY.seenRefusals[seen.refused]) ??
    (lists.refused && GALLERY.listRefusals[lists.refused]) ??
    nominations.reply
  return (
    <SeenSheet
      film={seen.open}
      mark={seen.open && seen.markOf(seen.open)}
      refused={status}
      onSay={(said) => seen.open && void seen.say(seen.open, said)}
      onClose={() => seen.setOpen(null)}
    />
  )
}

/** The count and the grid while a change of filters is on its way. */
function PendingResults({ label }: { label: string }) {
  return (
    <section
      aria-label={label}
      aria-busy="true"
      className="flex min-w-0 flex-col gap-4"
    >
      <p className="font-ui text-control-m">
        <span className="sr-only">{GALLERY.counting}</span>
        <SkeletonText width="40%" />
      </p>
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5">
        {Array.from({ length: 9 }, (_, i) => (
          <PosterCardSkeleton key={i} />
        ))}
      </div>
    </section>
  )
}

type ResultsProps = {
  gallery: GalleryView
  search: GallerySearch
  go?: (next: GallerySearch) => void
  more?: MorePages
  seen: SeenMarks
  lists: WatchlistMarks
  live: {
    readonly seen: boolean
    readonly list: boolean
    readonly nominate: boolean
  }
  sessions: ReadonlyArray<NominationSession> | undefined
  nominations: Nominations
}

function Results({
  gallery,
  search,
  go,
  more,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: ResultsProps) {
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const stopped = gallery.streaming?.stopped === true
  const words = wordsOf(search)
  // Scrolling asks for the next page, but not past a streaming page that
  // stopped at the reach (each looks up 200 films), nor again after one
  // that failed: those wait for the button.
  const auto = more && !stopped && !more.failed ? more.more : undefined
  return (
    <section
      aria-label={words.list}
      className="flex min-w-0 flex-col gap-3 min-[560px]:gap-4"
    >
      <PeopleRow people={gallery.people} />
      {/* The count, Dar notas beside it (#1594), and Ordenar at the end
          of the line (#1558), the chips' row above kept to the filters.
          Positioned: on the phone, Ordenar's menu spans this line. */}
      <div className="flex flex-col gap-1">
        <div className="relative flex items-center gap-3">
          {!gallery.streaming && (
            <p
              aria-live="polite"
              className="font-ui text-control-m text-fg tabular-nums"
            >
              {GALLERY.count(gallery.total)}
            </p>
          )}
          <RateLink search={search} />
          <div className="ml-auto min-w-0">
            <GallerySortMenu search={search} go={go} end />
          </div>
        </div>
        <SortCaption gallery={gallery} search={search} />
      </div>
      <Warnings warnings={gallery.warnings ?? []} />
      {gallery.films.length === 0 ? (
        <Empty search={search} stopped={stopped} go={go} />
      ) : (
        <Grid
          films={gallery.films}
          label={words.list}
          focusOn={focusOn}
          onEnd={auto}
          seen={seen}
          lists={lists}
          live={live}
          sessions={sessions}
          nominations={nominations}
        />
      )}
      {gallery.more && more && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          skeletons={stopped ? 0 : 4}
          words={moreWords(stopped, words.more)}
          onMore={() => {
            setFocusOn(gallery.films.length + 1)
            more.more()
          }}
        />
      )}
    </section>
  )
}

/** "Filmes" and "Séries" (#531): links to the same filters of the other
 * kind, from the first page; the page's own is the current one. */
function KindSwitch({
  search,
  go,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
}) {
  const kinds = [
    [GALLERY.films, undefined],
    [GALLERY.shows, 'serie'],
  ] as const
  const targets = new Map(
    kinds.map(([, tipo]) => {
      const next = { ...search, tipo }
      return [galleryHref(next), gallerySearch(next)] as const
    }),
  )
  return (
    <SegmentedLinks
      label={GALLERY.kinds}
      options={kinds.map(([label, tipo]) => ({
        href: galleryHref({ ...search, tipo }),
        label,
        current: search.tipo === tipo,
      }))}
      go={
        go &&
        ((href) => {
          const next = targets.get(href)
          if (next) go(next)
        })
      }
    />
  )
}

function CatalogFilters({
  gallery,
  search,
  onSearch,
  arrivals,
}: {
  gallery: GalleryView
  search: GallerySearch
  onSearch: ((next: GallerySearch, replace?: boolean) => void) | undefined
  arrivals: boolean
}) {
  return (
    <>
      <ExploreTabs current="catalog" arrivals={arrivals} />
      {/* The search and Filmes · Séries on one row, also on the phone
          (#1599), so the first posters come into the first half of the
          screen. */}
      <div className="flex items-end gap-2 min-[900px]:gap-4">
        <GalleryTitleSearch
          search={search}
          go={onSearch && ((next) => onSearch(next, true))}
        />
        <div className="w-40 shrink-0 min-[900px]:w-64">
          <KindSwitch search={search} go={onSearch} />
        </div>
      </div>
      {/* The prizes and lists are of films: none under Séries (#1043). */}
      {search.tipo !== 'serie' && (
        <GalleryShelves
          search={search}
          topRated={gallery.options.topRated.size}
          go={onSearch}
        />
      )}
      <div className="sticky top-0 z-[5] -mx-4 border-b border-line bg-canvas px-4">
        <GalleryFilterBar
          options={gallery.options}
          search={search}
          keep={searchOnly(search) as Record<string, string>}
          onSearch={onSearch}
          shelves={search.tipo !== 'serie'}
          quick
          noun={
            search.tipo === 'serie'
              ? { one: 'série', many: 'séries', none: 'Nenhuma série' }
              : undefined
          }
        />
      </div>
    </>
  )
}

type GalleryScreenProps = {
  /** Null when the engine cannot run here. */
  gallery: GalleryView | null
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
  /** The filters changed and their list is on its way: `gallery` is the
   * last one's, for the header; the grid waits. */
  pending?: boolean
  search: GallerySearch
  /** Goes to the Galeria of `next` without loading the page again;
   * `replace`, in place of the address (the search box as she types). */
  onSearch?: (next: GallerySearch, replace?: boolean) => void
  /** Explorar's Chegou tab: one of her Casas has Serviços (#1419). */
  arrivals?: boolean
  /** Posts a poster's Já vi (#562); none, no "Já vi". */
  sendSeen?: SendSeen
  /** Posts a poster's "Quero ver" (#566); none, no toggle. */
  sendWatchlist?: SendWatchlist
  /** The open Sessions where she is a Presente (#567). */
  sessions?: ReadonlyArray<NominationSession>
  /** Posts a poster's Indicação (#567); none, no Session rows. */
  sendNominate?: SendNominate
}

export function GalleryScreen({
  gallery,
  more,
  pending = false,
  search,
  onSearch,
  sendSeen,
  sendWatchlist,
  sessions,
  sendNominate,
  arrivals = false,
}: GalleryScreenProps) {
  const { live, seen, lists, nominations } = usePosterActions(
    sendSeen,
    sendWatchlist,
    sendNominate,
  )
  if (gallery === null) return <Unavailable arrivals={arrivals} />
  return (
    <FilmSheetHost kind={search.tipo === 'serie' ? 'show' : 'film'}>
      <Page>
        <CatalogFilters
          gallery={gallery}
          search={search}
          onSearch={onSearch}
          arrivals={arrivals}
        />
        <div className="flex flex-col gap-3 min-[560px]:gap-4">
          {pending ? (
            <PendingResults label={wordsOf(search).list} />
          ) : (
            <Results
              gallery={gallery}
              search={search}
              go={onSearch}
              more={more}
              seen={seen}
              lists={lists}
              live={live}
              sessions={sessions}
              nominations={nominations}
            />
          )}
        </div>
        <Sheet seen={seen} lists={lists} nominations={nominations} />
      </Page>
    </FilmSheetHost>
  )
}
