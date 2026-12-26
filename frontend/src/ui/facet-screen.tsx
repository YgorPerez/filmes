import type { ReactNode } from 'react'
import type { FacetPage } from '@filmes/engine'
import {
  FACET_WORDS,
  facetCount,
  facetGallery,
  facetHref,
  facetInExplore,
  facetOfGallery,
  facetOrders,
  isTmdbStudio,
  type FacetKind,
} from '@filmes/finder/facet-page'
import type { FacetSearch } from '@filmes/finder/facet-search'
import { kindFields } from '@filmes/finder/kind-choices'
import { filtersOn, type GallerySearch } from '#/content/gallery-search'
import type { GalleryView } from '#/platform/people'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { EmptyState } from './ds/notice'
import { PageHeader } from './ds/page-header'
import {
  DisplayButton,
  FilterRows,
  FiltersButton,
  KindChips,
} from './explore-header'
import type { MorePages } from './feed'
import {
  GalleryFilters,
  GalleryQuickFilters,
  PendingResults,
  Results,
} from './gallery'
import { ShareButton } from './share-button'
import { TitleLinkCard } from './title-link-card'
import { useTitleBack } from './title-back'

// The page of a studio, a country or an original language (#3817): `/estudio/<id>`, `/pais/<id>` and `/idioma/<id>`,
// laid out as a person's (`name-screen.tsx`). The name, how many titles it has and how much of them she has seen, which
// are of the whole page whatever is filtered; Compartilhar and the way to Explorar with this filter on; then Explorar's
// own filters over the grid, which narrow only these titles. The page's own value is not among them, so no chip takes
// it out. The filters and the order stay in the address, and the grid reads on as it scrolls. Anyone opens it: a visitor
// reads only how many titles there are, and no filter about a Pessoa.

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-4 px-gutter pt-2 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

type TitlesProps = {
  page: FacetPage
  /** Null when the engine cannot run here. */
  gallery: GalleryView | null
  /** The next page of the grid. */
  more?: MorePages
  /** The filters changed and their list is on its way. */
  pending?: boolean
  search: FacetSearch
  /** Goes to a search in place; none, by the link. */
  onSearch?: (next: FacetSearch) => void
  /** Nobody is logged in. */
  visitor?: boolean
}

export function FacetScreen({
  origin = '',
  ...titles
}: Omit<TitlesProps, 'page'> & {
  page: FacetPage | null
  /** The site's address, for the link to share. */
  origin?: string
}) {
  const { page, gallery } = titles
  if (page === null || gallery === null) return <Unavailable />
  return (
    <Page>
      <Head page={page} origin={origin} visitor={titles.visitor === true} />
      {page.total === 0 ? (
        <EmptyState icon="film" title={FACET_WORDS.empty}>
          {FACET_WORDS.emptyHint[page.kind]}
        </EmptyState>
      ) : (
        <Titles {...titles} page={page} gallery={gallery} />
      )}
    </Page>
  )
}

/** The name, how many titles and how much she saw, Compartilhar and the way
 * to Explorar. */
function Head({
  page,
  origin,
  visitor,
}: {
  page: FacetPage
  origin: string
  visitor: boolean
}) {
  const back = useTitleBack(visitor)
  return (
    <>
      <PageHeader title={page.name} lead={facetCount(page)} back={back} />
      <div className="flex flex-wrap items-start gap-2">
        <ShareButton
          url={`${origin}${facetHref(page)}`}
          title={page.name}
          text={page.name}
          icon={<Icon name="share" size={20} />}
          variant="secondary"
        />
        {!isTmdbStudio(page.id) && (
          <AppLink
            href={facetInExplore(page)}
            className={buttonClass({ variant: 'secondary' })}
          >
            {FACET_WORDS.explore}
          </AppLink>
        )}
      </div>
    </>
  )
}

/** Explorar's choices without the page's own value, which every title here
 * has. */
const without = (
  options: GalleryView['options'],
  { kind, id }: FacetPage,
): GalleryView['options'] => ({
  ...options,
  ...(kind === 'country' && {
    countries: options.countries.filter((each) => each.id !== id),
  }),
  ...(kind === 'language' && {
    languages: options.languages.filter((each) => each.id !== id),
  }),
})

/** The filters and the grid under them. */
function Titles({
  page,
  gallery,
  more,
  pending = false,
  search,
  onSearch,
  visitor = false,
}: TitlesProps & { gallery: GalleryView }) {
  const asked = facetGallery(search)
  const options = without(gallery.options, page)
  const go =
    onSearch && ((next: GallerySearch) => onSearch(facetOfGallery(next)))
  const hrefOf = (next: GallerySearch) => facetHref(page, facetOfGallery(next))
  const { ordem } = asked
  return (
    <>
      <GalleryFilters
        options={options}
        search={asked}
        onSearch={go ?? (() => undefined)}
        within={{ kind: page.kind, id: page.id }}
        opener={(open, band) => (
          <FilterRows
            search={
              <>
                <FiltersButton on={filtersOn(asked)} onOpen={() => open()} />
                <DisplayButton
                  choices={facetOrders(search)}
                  hrefOf={(next) => facetHref(page, next)}
                  go={onSearch}
                />
              </>
            }
            row={{
              kinds: <KindChips search={asked} hrefOf={hrefOf} go={go} />,
              quick: (
                <GalleryQuickFilters
                  options={options}
                  search={asked}
                  go={go}
                  hrefOf={hrefOf}
                  marks={!visitor}
                  openFacet={open}
                />
              ),
              active: band,
            }}
          />
        )}
      />
      {pending ? (
        <PendingResults label={FACET_WORDS.titles} />
      ) : (
        <Results
          gallery={gallery}
          search={asked}
          go={go}
          more={more}
          page={{
            hrefOf,
            cleared: { ...(ordem && { ordem }) },
            emptyHint: FACET_WORDS.filteredHint,
            narrowed:
              filtersOn(asked) > 0 || Object.keys(kindFields(asked)).length > 0,
            poster: (film, n) => (
              <TitleLinkCard film={film} priority={n === 1} />
            ),
          }}
        />
      )}
    </>
  )
}

function Unavailable() {
  return (
    <Page>
      <div role="alert">
        <EmptyState icon="alert" title={FACET_WORDS.unavailableTitle}>
          {FACET_WORDS.unavailable}
        </EmptyState>
      </div>
    </Page>
  )
}

/** The 404 of the page: no title of the Catálogo has the id. */
export function UnknownFacet({ kind }: { kind: FacetKind }) {
  return (
    <Page>
      <EmptyState
        icon="search"
        title={FACET_WORDS.unknown[kind]}
        action={
          <AppLink
            href="/explorar"
            className={buttonClass({ variant: 'secondary' })}
          >
            {FACET_WORDS.home}
          </AppLink>
        }
      >
        {FACET_WORDS.unknownLead}
      </EmptyState>
    </Page>
  )
}
