import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { readGallery } from '#/content/gallery'
import { gallerySearch } from '#/content/gallery-search'
import { GalleryScreen } from '#/ui/gallery'
import { postSeen } from '#/ui/gallery-seen'
import { postWatchlist } from '#/ui/gallery-watchlist'

export const Route = createFileRoute('/_owner/galeria/')({
  validateSearch: gallerySearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => readGallery({ data: deps }),
  staticData: { wide: true },
  component: GalleryRoute,
})

function GalleryRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return (
    <GalleryScreen
      gallery={Route.useLoaderData()}
      search={search}
      sendSeen={postSeen}
      sendWatchlist={postWatchlist}
      onSearch={(next, hash) =>
        navigate({ search: next, hash, resetScroll: hash === undefined })
      }
    />
  )
}
