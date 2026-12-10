import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { gallerySearch } from '#/content/gallery-search'
import { arrivalsTab } from '#/ui/explore-tabs-query'
import { GalleryScreen } from '#/ui/gallery'
import {
  galleryQuery,
  galleryViewOf,
  nominationSessionsQuery,
} from '#/ui/gallery-query'
import { postNominate } from '#/ui/gallery-nominate'
import { postSeen } from '#/ui/gallery-seen'
import { postWatchlist } from '#/ui/gallery-watchlist'
import { useKeptListPages } from '#/ui/kit/infinite-list'
import { PageSkeleton } from '#/ui/page-skeleton'
import { pendingShape } from '#/ui/page-pending'

// Explorar is the Galeria (#556, #1478): the grid of the whole Catálogo,
// with the title search on top and the filters in the address. A change
// of filters or of the search stays on the page (#1040): the loader of
// the same route does not wait for the new list, the header and the bar
// stay, and only the grid waits (`useKeptListPages`). The whole page's
// skeleton is for coming in from elsewhere. Chegou's tab only when one of
// her Casas has Serviços (#1419).

export const Route = createFileRoute('/_owner/explorar')({
  validateSearch: gallerySearch,
  loaderDeps: ({ search }) => search,
  // The open Sessions of the Indicar menu are read by the screen, after
  // the grid: only the poster's menu offers them (#1041).
  loader: async ({ deps, context, cause }) => {
    const pages = context.queryClient.ensureInfiniteQueryData(
      galleryQuery(deps),
    )
    const arrivals = arrivalsTab(context.queryClient)
    if (cause === 'stay') {
      pages.catch(() => undefined)
      return { arrivals: await arrivals }
    }
    await pages
    return { arrivals: await arrivals }
  },
  component: ExploreRoute,
  pendingComponent: pendingShape('grid'),
})

function ExploreRoute() {
  const search = Route.useSearch()
  const { arrivals } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  const sessions = useQuery(nominationSessionsQuery()).data ?? []
  const list = useKeptListPages(galleryQuery(search))
  if (list === null) return <PageSkeleton shape="grid" />
  return (
    <GalleryScreen
      gallery={galleryViewOf(list.pages)}
      more={list}
      pending={list.pending}
      arrivals={arrivals}
      sessions={sessions}
      sendNominate={postNominate}
      search={search}
      sendSeen={postSeen}
      sendWatchlist={postWatchlist}
      onSearch={(next, replace) => navigate({ search: next, replace })}
    />
  )
}
