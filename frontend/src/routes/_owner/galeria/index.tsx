import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { readNominationSessions } from '#/content/gallery'
import { gallerySearch } from '#/content/gallery-search'
import { GalleryScreen } from '#/ui/gallery'
import { galleryQuery, galleryViewOf } from '#/ui/gallery-query'
import { postNominate } from '#/ui/gallery-nominate'
import { postSeen } from '#/ui/gallery-seen'
import { postWatchlist } from '#/ui/gallery-watchlist'
import { useListPages } from '#/ui/kit/infinite-list'
import { pendingShape } from '#/ui/page-skeleton'

export const Route = createFileRoute('/_owner/galeria/')({
  validateSearch: gallerySearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    const [, sessions] = await Promise.all([
      context.queryClient.ensureInfiniteQueryData(galleryQuery(deps)),
      readNominationSessions(),
    ])
    return { sessions }
  },
  component: GalleryRoute,
  pendingComponent: pendingShape('grid'),
})

function GalleryRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { sessions } = Route.useLoaderData()
  const list = useListPages(galleryQuery(search))
  return (
    <GalleryScreen
      gallery={galleryViewOf(list.pages)}
      more={list}
      sessions={sessions}
      sendNominate={postNominate}
      search={search}
      sendSeen={postSeen}
      sendWatchlist={postWatchlist}
      onSearch={(next) => navigate({ search: next })}
    />
  )
}
