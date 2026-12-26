import { createFileRoute } from '@tanstack/react-router'
import { facetSearch } from '@filmes/finder/facet-search'
import { TITLE_HEADERS } from '#/content/film-page'
import {
  FacetNotFound,
  FacetPending,
  FacetRoute,
  loadFacet,
} from '#/ui/facet-route'
import { noindexHead } from '#/ui/route-head'

// The page of a studio (#3817), by its Wikidata id: open to anyone, as a person's (`/nome`), and never indexed.
export const Route = createFileRoute('/estudio/$id')({
  validateSearch: facetSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps, context, cause }) =>
    loadFacet({ kind: 'studio', id: params.id }, deps, context, cause),
  head: noindexHead,
  headers: () => TITLE_HEADERS,
  notFoundComponent: () => <FacetNotFound kind="studio" />,
  component: StudioPage,
  pendingComponent: () => <FacetPending kind="studio" />,
})

function StudioPage() {
  const search = Route.useSearch()
  const data = Route.useLoaderData()
  return <FacetRoute kind="studio" search={search} data={data} />
}
