import { lazyRouteComponent } from '@tanstack/react-router'
import { facetSearch } from '@filmes/finder/facet-search'
import type { FacetAsked } from './facet-load'

// The options of `/estudio/$id`, `/pais/$id` and `/idioma/$id` (#3817): written once, because a route's options go in the
// entry chunk every page loads, and three copies of them passed its budget. The page reads its kind from the route.

const screens = () => import('./facet-route')

/** Open to anyone, as a person's page (`/nome`), and never indexed. A new object for
 * each route: the router writes the route's id into it. */
export const facetPageRoute = () => ({
  validateSearch: facetSearch,
  loaderDeps: ({ search }: Pick<FacetAsked, 'search'>) => search,
  loader: async ({ deps, ...asked }: LoaderAsk) =>
    (await import('./facet-load')).loadFacet({ ...asked, search: deps }),
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => ({ 'X-Robots-Tag': 'noindex' }),
  component: lazyRouteComponent(screens, 'FacetRoute'),
  pendingComponent: lazyRouteComponent(screens, 'FacetPending'),
  notFoundComponent: lazyRouteComponent(screens, 'FacetNotFound'),
})

type LoaderAsk = Omit<FacetAsked, 'search'> & {
  readonly deps: FacetAsked['search']
}
