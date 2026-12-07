import { queryOptions, useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { readNominationSessions } from '#/content/gallery'
import { gallerySearch } from '#/content/gallery-search'
import { GalleryScreen } from '#/ui/gallery'
import { galleryQuery, galleryViewOf } from '#/ui/gallery-query'
import { postNominate } from '#/ui/gallery-nominate'
import { postSeen } from '#/ui/gallery-seen'
import { postWatchlist } from '#/ui/gallery-watchlist'
import { useKeptListPages } from '#/ui/kit/infinite-list'
import { PageSkeleton, pendingShape } from '#/ui/page-skeleton'

// The Galeria (#556). A change of filters stays on the page (#1040): the
// loader of the same route does not wait for the new list, the header and
// the band stay, and only the grid waits (`useKeptListPages`). The whole
// page's skeleton is for coming in from elsewhere.

/** The open Sessões of the Indicação menu (#567): read once on the way
 * in, again behind the page when a minute old. */
const nominationSessions = queryOptions({
  queryKey: ['galeria', 'sessoes'],
  queryFn: () => readNominationSessions(),
  staleTime: 60_000,
})

export const Route = createFileRoute('/_owner/galeria/')({
  validateSearch: gallerySearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context, cause }) => {
    const pages = context.queryClient.ensureInfiniteQueryData(
      galleryQuery(deps),
    )
    const sessions = context.queryClient.ensureQueryData({
      ...nominationSessions,
      revalidateIfStale: true,
    })
    if (cause === 'stay') {
      pages.catch(() => undefined)
      sessions.catch(() => undefined)
      return
    }
    await Promise.all([pages, sessions])
  },
  component: GalleryRoute,
  pendingComponent: pendingShape('grid'),
})

function GalleryRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const sessions = useQuery(nominationSessions).data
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
