import { createFileRoute } from '@tanstack/react-router'
import { readReleases } from '#/content/releases'
import { releasesOrder } from '#/content/releases-address'
import { arrivalsTab } from '#/ui/explore-tabs-query'
import { Releases } from '#/ui/releases'
import { pendingShape } from '#/ui/page-pending'

// The Lançamentos (#641): Nos cinemas and Chegando, by date or, with
// `?ordem=nota`, by the Dono's Nota prevista; a tab of Explorar (#1478).
export const Route = createFileRoute('/_owner/lancamentos')({
  // The date order is the bare address: no `?ordem=data` written into it.
  validateSearch: (search) => ({
    ordem:
      releasesOrder(search.ordem) === 'nota' ? ('nota' as const) : undefined,
  }),
  loaderDeps: ({ search }) => ({ ordem: releasesOrder(search.ordem) }),
  loader: async ({ deps, context }) => {
    const [page, arrivals] = await Promise.all([
      readReleases({ data: deps.ordem }),
      arrivalsTab(context.queryClient),
    ])
    return { page, arrivals }
  },
  component: ReleasesRoute,
  pendingComponent: pendingShape('grid'),
})

function ReleasesRoute() {
  const { page, arrivals } = Route.useLoaderData()
  return (
    <Releases
      page={page}
      order={releasesOrder(Route.useSearch().ordem)}
      arrivals={arrivals}
    />
  )
}
