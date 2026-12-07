import { createFileRoute } from '@tanstack/react-router'
import { searchFor, searchParam } from '#/content/catalog-search'
import { SearchScreen } from '#/ui/search-results'
import { pendingShape } from '#/ui/page-skeleton'

// The Catálogo search's page (#476), where Enter in the top bar's box
// leads: every kind the text finds, with no `?q=` an empty search.
export const Route = createFileRoute('/_owner/buscar')({
  validateSearch: (search) => ({ q: searchParam(search.q) }),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps }) => ({ answer: await searchFor(deps.q, 'all') }),
  staticData: { ownSearch: true },
  component: SearchRoute,
  pendingComponent: pendingShape('list'),
})

function SearchRoute() {
  const { answer } = Route.useLoaderData()
  return <SearchScreen answer={answer} />
}
