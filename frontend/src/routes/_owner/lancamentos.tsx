import { createFileRoute } from '@tanstack/react-router'
import { readReleases } from '#/content/releases'
import { releasesSearch, type ReleasesSearch } from '#/content/releases-address'
import { arrivalsTab } from '#/ui/explore-tabs-query'
import { Releases } from '#/ui/releases'
import { pendingShape } from '#/ui/page-pending'

// The Lançamentos (#641): Nos cinemas and Chegando, by date or, with
// `?ordem=nota`, by the Dono's Nota prevista, with the filters of #1543 in
// the address; a tab of Explorar (#1478).
export const Route = createFileRoute('/_owner/lancamentos')({
  // The date order and a filter off are the bare address.
  validateSearch: (search): ReleasesSearch => releasesSearch(search),
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ deps, context }) => {
    const [page, arrivals] = await Promise.all([
      readReleases({ data: deps.search }),
      arrivalsTab(context.queryClient),
    ])
    return { page, arrivals }
  },
  component: ReleasesRoute,
  pendingComponent: pendingShape('grid'),
})

function ReleasesRoute() {
  const { page, arrivals } = Route.useLoaderData()
  const navigate = Route.useNavigate()
  const go = (next: ReleasesSearch) => {
    void navigate({ search: next })
  }
  return (
    <Releases
      page={page}
      search={Route.useSearch()}
      arrivals={arrivals}
      onSearch={go}
    />
  )
}
