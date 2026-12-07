import { createFileRoute } from '@tanstack/react-router'
import { readReleases } from '#/content/releases'
import { releasesOrder } from '#/content/releases-address'
import { Releases } from '#/ui/releases'
import { pendingShape } from '#/ui/page-skeleton'

// The Lançamentos (#641): Nos cinemas and Chegando, by date or, with
// `?ordem=nota`, by the Dono's Nota prevista.
export const Route = createFileRoute('/_owner/lancamentos')({
  // The date order is the bare address: no `?ordem=data` written into it.
  validateSearch: (search) => ({
    ordem:
      releasesOrder(search.ordem) === 'nota' ? ('nota' as const) : undefined,
  }),
  loaderDeps: ({ search }) => ({ ordem: releasesOrder(search.ordem) }),
  loader: ({ deps }) => readReleases({ data: deps.ordem }),
  component: ReleasesRoute,
  pendingComponent: pendingShape('grid'),
})

function ReleasesRoute() {
  return (
    <Releases
      page={Route.useLoaderData()}
      order={releasesOrder(Route.useSearch().ordem)}
    />
  )
}
