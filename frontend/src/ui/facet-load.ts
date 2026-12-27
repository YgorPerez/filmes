import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { notFound, redirect } from '@tanstack/react-router'
import type { FacetPage } from '@filmes/engine'
import {
  facetGallery,
  facetHref,
  facetOf,
  facetOfGallery,
  type Facet,
  type FacetKind,
} from '@filmes/finder/facet-page'
import type { FacetSearch } from '@filmes/finder/facet-search'
import { readFacetPage } from '#/content/facet-page'
import { asksForAPessoa, visitorSearch } from '#/content/gallery-search'
import { useKeptListPages } from './cursor-list'
import { galleryQuery, galleryViewOf } from './gallery-query'

// What the page of a studio, a country or a language reads before it draws (#3817).

/** The header of the page of a studio, a country or a language (#3817). A
 * change of filters keeps it: it is of the whole page. One the server could
 * not read (null) is asked again on the next visit. */
const facetQuery = (facet: Facet, person?: string) =>
  queryOptions({
    queryKey: ['galeria', 'pagina', { ...facet, person }],
    queryFn: () => readFacetPage({ data: facet }),
    staleTime: ({ state }) =>
      state.data === null ? 0 : Number.POSITIVE_INFINITY,
  })

/** The titles of the page, narrowed by its address. */
const titlesQuery = (facet: Facet, search: FacetSearch, person?: string) =>
  galleryQuery(facetGallery(search), person, facet)

/** The titles as the screen shows them: `list` reads on, and `gallery` is
 * what it holds so far. */
export function useFacetTitles(
  facet: Facet,
  search: FacetSearch,
  person?: string,
) {
  const { list, failed } = useKeptListPages(titlesQuery(facet, search, person))
  return { list, failed, gallery: list && galleryViewOf(list.pages) }
}

/** The page each route is. */
export const FACET_KINDS: Readonly<Record<string, FacetKind>> = {
  '/estudio/$id': 'studio',
  '/pais/$id': 'country',
  '/idioma/$id': 'language',
}

/** What the loader is given. */
export type FacetAsked = {
  readonly route: { readonly id: string }
  readonly params: { readonly id: string }
  readonly search: FacetSearch
  readonly context: {
    readonly owner: { readonly person: string } | null
    readonly origin: string
    readonly queryClient: QueryClient
  }
  readonly cause: string
}

export type FacetLoaded = { page: FacetPage | null; origin: string }

/** The header, with the grid's first page in its query. A change of filters
 * (`stay`) finds the header kept and does not wait for the new grid, which
 * waits in its place. A variant's address goes to the page of the whole, and
 * a visitor's says only what she reads. */
export async function loadFacet({
  route,
  params,
  search,
  context: { owner, origin, queryClient },
  cause,
}: FacetAsked): Promise<FacetLoaded> {
  const facet = facetOf({ kind: FACET_KINDS[route.id], id: params.id })
  if (!facet) throw notFound()
  const gallery = facetGallery(search)
  if (!owner && asksForAPessoa(gallery))
    throw redirect({
      href: facetHref(facet, facetOfGallery(visitorSearch(gallery))),
      replace: true,
    })
  const titles = queryClient.ensureInfiniteQueryData(
    titlesQuery(facet, search, owner?.person),
  )
  if (cause === 'stay') titles.catch(() => undefined)
  const [page] = await Promise.all([
    queryClient.fetchQuery(facetQuery(facet, owner?.person)),
    cause === 'stay' ? undefined : titles,
  ])
  if (page === 'unknown') throw notFound()
  if (page && page.id !== facet.id)
    throw redirect({ href: facetHref(page, search), replace: true })
  return { page, origin }
}
