import type { FilmPage } from '@filmes/engine'
import {
  SIMILAR_LIST,
  similarSearch,
  type SimilarList as OfTitle,
} from '@filmes/finder/similar-list'
import type { TitleCard } from '@filmes/finder/title-card'
import { QueryClientProvider } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  filtersOn,
  galleryHref,
  visitorSearch,
  type GallerySearch,
} from '#/content/gallery-search'
import { titlePath } from '#/content/paths'
import type { GalleryView } from '#/platform/people'
import { Button } from './ds/button'
import { EmptyState } from './ds/notice'
import { LoadMore } from './ds/virtual-grid'
import { FilterRows, FiltersButton } from './explore-header'
import type { MorePages } from './feed'
import { TAB_IDS } from './film-sections'
import { FILTERS_ROOM, SimilarGrid } from './film-similar'
import {
  GalleryFilters,
  GalleryQuickFilters,
  PendingResults,
  ResultsHeader,
  Warnings,
} from './gallery'
import { GALLERY, galleryQuery, galleryViewOf } from './gallery-query'
import { useKeptChoice } from './kept-choice'
import { usePageClient } from './page-client'
import { useKeptListPages } from './social-queries'

// "Todos" of the Parecidos past its first titles (#3841): up to 100, the next ones read as she scrolls, under
// Explorar's own filters. `film-similar.tsx` reads this file once the tab is open, and shows the first ones meanwhile.

/** Her filters, for the page's entry of the history: Back finds them, in a
 * sheet too. On the page the address says them, past the router, which would
 * read the page again for a new one (as `title-tabs.ts` writes the tab). */
function useFilters({ id, viewer }: FilmPage, paged: boolean) {
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [asked] = useState(() => {
    const said = similarSearch((paged && router?.state.location.search) || {})
    return viewer ? said : visitorSearch(said)
  })
  const [filters, keep] = useKeptChoice<GallerySearch>(`parecidos ${id}`, asked)
  const go = (next: GallerySearch) => {
    const chosen = similarSearch(next)
    keep(chosen)
    if (!paged) return
    const { pathname, hash } = window.location
    History.prototype.replaceState.call(
      window.history,
      window.history.state,
      '',
      pathname + queryOf(chosen) + hash,
    )
  }
  return [filters, go] as const
}

const queryOf = (filters: GallerySearch) => {
  const href = galleryHref(filters)
  return href.includes('?') ? href.slice(href.indexOf('?')) : ''
}

type ListProps = {
  page: FilmPage
  /** The first titles, which the tab opened with. */
  opening: readonly TitleCard[]
  /** It is the title's own page, not a sheet. */
  paged: boolean
}

export function SimilarList(props: ListProps) {
  return (
    <QueryClientProvider client={usePageClient()}>
      <Listed key={props.page.id} {...props} />
    </QueryClientProvider>
  )
}

function Listed({ page, opening, paged }: ListProps) {
  const [filters, go] = useFilters(page, paged)
  const { list, failed } = useKeptListPages(
    galleryQuery(filters, page.viewer?.person, {
      kind: 'similar',
      id: page.id,
    }),
  )
  const gallery = list && galleryViewOf(list.pages)
  return (
    <SimilarListView
      page={page}
      opening={opening}
      gallery={gallery}
      pending={list ? list.pending : !failed}
      more={list ?? undefined}
      filters={filters}
      onFilters={go}
    />
  )
}

export function SimilarListView({
  page,
  opening,
  gallery,
  pending,
  more,
  filters,
  onFilters,
}: Pick<ListProps, 'page' | 'opening'> & {
  /** None while they come, and when they do not. */
  gallery: GalleryView | null
  /** `gallery` is of the filters before these, or on its way. */
  pending: boolean
  more?: MorePages
  filters: GallerySearch
  onFilters: (next: GallerySearch) => void
}) {
  const narrowed = filtersOn(filters) > 0
  return (
    <div className="flex w-full min-w-0 flex-col gap-group">
      <Filters
        page={page}
        gallery={gallery}
        filters={filters}
        onFilters={onFilters}
      />
      {narrowed && pending ? (
        <PendingResults label={SIMILAR_LIST.label} />
      ) : narrowed && !gallery ? (
        <EmptyState
          icon="alert"
          title={GALLERY.unavailable}
          action={<Clear onClick={() => onFilters({})} />}
        >
          {GALLERY.unavailableHint}
        </EmptyState>
      ) : (
        <>
          {narrowed && gallery && (
            <ResultsHeader gallery={gallery} search={filters} />
          )}
          {gallery && <Warnings warnings={gallery.warnings ?? []} />}
          {narrowed && gallery?.films.length === 0 ? (
            <Empty clear={() => onFilters({})} />
          ) : (
            <Grown
              // With no filter the first ones stay as they are while the rest
              // comes, and are all there is when it does not.
              titles={(!pending && gallery?.films) || opening}
              more={gallery?.more && !pending ? more : undefined}
              stopped={gallery?.streaming?.stopped === true}
            />
          )}
        </>
      )}
    </div>
  )
}

/** Explorar's Filtros and its chips. The titles have one kind and one order,
 * so it has neither. */
function Filters({
  page,
  gallery,
  filters,
  onFilters,
}: Pick<
  Parameters<typeof SimilarListView>[0],
  'page' | 'gallery' | 'filters' | 'onFilters'
>) {
  const within: OfTitle = { kind: 'similar', id: page.id }
  const hrefOf = (next: GallerySearch) =>
    `${titlePath(page.id, page.kind)}${queryOf(similarSearch(next))}#${TAB_IDS.similar}`
  // The choices come with the list: the room they take is kept.
  if (!gallery) return <div className={FILTERS_ROOM} />
  return (
    // Its chips do not stick: the page's tabs are there.
    <div>
      <GalleryFilters
        options={gallery.options}
        search={filters}
        onSearch={onFilters}
        within={within}
        opener={(open, band) => (
          <FilterRows
            search={
              <FiltersButton on={filtersOn(filters)} onOpen={() => open()} />
            }
            row={{
              quick: (
                <GalleryQuickFilters
                  options={gallery.options}
                  search={filters}
                  go={onFilters}
                  hrefOf={hrefOf}
                  marks={page.viewer !== undefined && page.viewer !== null}
                  openFacet={open}
                />
              ),
              active: band,
            }}
          />
        )}
      />
    </div>
  )
}

function Empty({ clear }: { clear: () => void }) {
  return (
    <EmptyState
      icon="filter"
      title={SIMILAR_LIST.empty}
      action={<Clear onClick={clear} />}
    >
      {SIMILAR_LIST.emptyHint}
    </EmptyState>
  )
}

const Clear = ({ onClick }: { onClick: () => void }) => (
  <Button variant="secondary" onClick={onClick}>
    {SIMILAR_LIST.clear}
  </Button>
)

/** How far under the screen the end is when the next ones are read. */
const AHEAD = '300px'

/** The grid, which reads on as its end nears the screen, of the page or of the
 * sheet it is in; after a page that failed, by the button. */
function Grown({
  titles,
  more,
  stopped,
}: {
  titles: readonly TitleCard[]
  more?: MorePages
  /** A streaming service: the walk stopped at its reach. */
  stopped: boolean
}) {
  const grid = useRef<HTMLDivElement>(null)
  const focusOn = useRef<number>(undefined)
  const auto = more && !more.failed && !stopped ? more.more : undefined
  const shown = titles.length
  // By the keyboard, she goes on from the first one the button brought.
  useEffect(() => {
    const at = focusOn.current
    if (at === undefined || at >= shown) return
    grid.current
      ?.querySelector<HTMLElement>(`li:nth-child(${at + 1}) a`)
      ?.focus()
    focusOn.current = undefined
  }, [shown])
  return (
    <div ref={grid} className="flex flex-col gap-group">
      <SimilarGrid titles={titles} />
      {auto && <End key={shown} reach={auto} />}
      {more && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          skeletons={stopped ? 0 : 4}
          words={{
            more: stopped ? GALLERY.lookMore : GALLERY.moreTitles,
            loading: GALLERY.loadingMore,
            failed: GALLERY.moreFailed,
          }}
          onMore={() => {
            focusOn.current = shown
            more.more()
          }}
        />
      )}
    </div>
  )
}

/** Reads on when it nears the screen: another one after each page, which may
 * leave it in sight. */
function End({ reach }: { reach: () => void }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!end.current) return
    const near = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && reach(),
      { rootMargin: `0px 0px ${AHEAD}` },
    )
    near.observe(end.current)
    return () => near.disconnect()
  }, [reach])
  return <div ref={end} />
}
