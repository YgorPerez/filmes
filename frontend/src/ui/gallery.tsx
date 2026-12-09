import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  galleryHref,
  gallerySearch,
  type GallerySearch,
} from '#/content/gallery-search'
import type { NominationSession } from '#/content/gallery-nominate'
import type { GalleryView } from '#/platform/gallery'
import { GalleryFilterBar } from './gallery-filter-bar'
import { GalleryServiceRow } from './gallery-service-row'
import { GalleryShelves } from './gallery-shelves'
import { GALLERY } from './gallery.copy'
import { BACK_TO_EXPLORE } from './tab-landings.copy'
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
import { PageHeader } from './ds/page-header'
import { SegmentedLinks } from './ds/segmented-links'
import { useHydrated } from './kit/fetch-form'
import type { MorePages } from './kit/more-button'
import { VirtualGrid, type GridColumns } from './kit/virtual-grid'

// The Galeria (#556, map #452): the whole Catálogo as a grid of tapes,
// each opening the film's page (`/filme/<id>`, #472), and the filters. The
// filters live in the address, so a filtered Galeria is a link, and a
// change of filter applies at once. The grid grows as it scrolls (#894):
// the next page comes when its end nears the screen, and only the rows
// near the screen are drawn. "Mais filmes" at the foot asks for the page
// by hand, by keyboard, and puts the focus on its first poster. The
// filters are a bar that sticks to the top: the sheet's button and the
// band of what is on (#989). Above them, "Filmes" and "Séries" (#531):
// two links, since a page is of one kind, which keep the other filters.
// Redrawn on the design system for the phone in #992: the way back to
// Explorar, the switch as a segmented control, the shelves in a row that
// scrolls sideways, the count over the grid, and the cards' skeletons
// while a page comes. The film's sheet (#990) opens over the grid. A
// change of filters keeps the page (#1040): while the new list comes, the
// count and the grid are skeletons, and the header, the shelves and the
// band stay. The bar that sticks takes the whole width, on the canvas, so
// the posters pass under it and never show around the Filtros button.

/** The words of the page's kind: films or Séries de TV (#531). */
const wordsOf = (search: GallerySearch) =>
  search.tipo === 'serie'
    ? {
        list: GALLERY.shows,
        count: GALLERY.showCount,
        more: GALLERY.moreShows,
        empty: GALLERY.showsEmpty,
        emptyHint: GALLERY.showsEmptyHint,
      }
    : {
        list: GALLERY.films,
        count: GALLERY.count,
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
    <a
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
    </a>
  )
}

/** The count, in sight over the grid. Under a streaming service (#559)
 * the count is unknown, and it says how far it looked. */
function CountBar({
  gallery,
  search,
}: {
  gallery: GalleryView
  search: GallerySearch
}) {
  return (
    <p
      aria-live="polite"
      className="font-ui text-control-m text-fg tabular-nums"
    >
      {gallery.streaming === undefined
        ? wordsOf(search).count(gallery.total)
        : GALLERY.looked(gallery.streaming.looked, search.ordem ?? 'votos')}
    </p>
  )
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
  go?: () => void
}) {
  const words = wordsOf(search)
  return (
    <EmptyState
      icon="filter"
      title={stopped ? GALLERY.emptySoFar : words.empty}
      action={
        <GoLink
          href={galleryHref(kindOnly(search))}
          go={go}
          className={buttonClass({ variant: 'secondary' })}
        >
          {GALLERY.clear}
        </GoLink>
      }
    >
      {stopped ? GALLERY.emptySoFarHint : words.emptyHint}
    </EmptyState>
  )
}

function Unavailable() {
  return (
    <Page>
      <PageHeader title={GALLERY.title} back={BACK_TO_EXPLORE} />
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
      <main className="mx-auto flex w-full max-w-page flex-col gap-4 px-4 pt-2 pb-10 min-[900px]:max-w-wide min-[900px]:pt-6">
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
    <section aria-label={words.list} className="flex min-w-0 flex-col gap-4">
      <CountBar gallery={gallery} search={search} />
      <Warnings warnings={gallery.warnings ?? []} />
      {gallery.films.length === 0 ? (
        <Empty
          search={search}
          stopped={stopped}
          go={go && (() => go(kindOnly(search)))}
        />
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
}: {
  /** Null when the engine cannot run here. */
  gallery: GalleryView | null
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
  /** The filters changed and their list is on its way: `gallery` is the
   * last one's, for the header; the grid waits. */
  pending?: boolean
  search: GallerySearch
  /** Goes to the Galeria of `next` without loading the page again. */
  onSearch?: (next: GallerySearch) => void
  /** Posts a poster's Já vi (#562); none, no "Já vi". */
  sendSeen?: SendSeen
  /** Posts a poster's "Quero ver" (#566); none, no toggle. */
  sendWatchlist?: SendWatchlist
  /** The open Sessions where she is a Presente (#567). */
  sessions?: ReadonlyArray<NominationSession>
  /** Posts a poster's Indicação (#567); none, no Session rows. */
  sendNominate?: SendNominate
}) {
  const { live, seen, lists, nominations } = usePosterActions(
    sendSeen,
    sendWatchlist,
    sendNominate,
  )
  if (gallery === null) return <Unavailable />
  return (
    <FilmSheetHost kind={search.tipo === 'serie' ? 'show' : 'film'}>
      <Page>
        <PageHeader
          title={GALLERY.title}
          lead={search.tipo === 'serie' ? GALLERY.leadShows : GALLERY.lead}
          back={BACK_TO_EXPLORE}
        />
        <KindSwitch search={search} go={onSearch} />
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
            keep={kindOnly(search)}
            onSearch={onSearch}
            shelves={search.tipo !== 'serie'}
            noun={
              search.tipo === 'serie'
                ? { one: 'série', many: 'séries', none: 'Nenhuma série' }
                : undefined
            }
          />
        </div>
        <GalleryServiceRow
          services={gallery.options.serviceRow}
          search={search}
          go={onSearch}
        />
        <div className="flex flex-col gap-4">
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
