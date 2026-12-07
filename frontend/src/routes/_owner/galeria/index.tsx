import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { gallerySearch } from '#/content/gallery-search'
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

// The Galeria (#556). A change of filters stays on the page (#1040): the
// loader of the same route does not wait for the new list, the header and
// the band stay, and only the grid waits (`useKeptListPages`). The whole
// page's skeleton is for coming in from elsewhere.

export const Route = createFileRoute('/_owner/galeria/')({
  validateSearch: gallerySearch,
  loaderDeps: ({ search }) => search,
  // The open Sessions of the Indicar menu are read by the screen, after
  // the grid: only the poster's menu offers them (#1041).
  loader: async ({ deps, context, cause }) => {
    const pages = context.queryClient.ensureInfiniteQueryData(
      galleryQuery(deps),
    )
    if (cause === 'stay') {
      pages.catch(() => undefined)
      return
    }
    await pages
  },
  component: GalleryRoute,
  pendingComponent: pendingShape('grid'),
})

function GalleryRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const sessions = useQuery(nominationSessionsQuery()).data ?? []
  const list = useKeptListPages(galleryQuery(search))
  if (list === null) return <PageSkeleton shape="grid" />
  return (
    <GalleryScreen
      gallery={galleryViewOf(list.pages)}
      more={list}
      pending={list.pending}
      sessions={sessions}
      sendNominate={postNominate}
      search={search}
      sendSeen={postSeen}
      sendWatchlist={postWatchlist}
      onSearch={(next) => navigate({ search: next })}
    />
  )
}
