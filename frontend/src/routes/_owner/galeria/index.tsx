import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { readGallery, readNominationSessions } from '#/content/gallery'
import { gallerySearch } from '#/content/gallery-search'
import { GalleryScreen } from '#/ui/gallery'
import { postNominate } from '#/ui/gallery-nominate'
import { postSeen } from '#/ui/gallery-seen'
import { postWatchlist } from '#/ui/gallery-watchlist'

export const Route = createFileRoute('/_owner/galeria/')({
  validateSearch: gallerySearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [gallery, sessions] = await Promise.all([
      readGallery({ data: deps }),
      readNominationSessions(),
    ])
    return { gallery, sessions }
  },
  staticData: { wide: true },
  component: GalleryRoute,
})

function GalleryRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { gallery, sessions } = Route.useLoaderData()
  return (
    <GalleryScreen
      gallery={gallery}
      sessions={sessions}
      sendNominate={postNominate}
      search={search}
      sendSeen={postSeen}
      sendWatchlist={postWatchlist}
      onSearch={(next, hash) =>
        navigate({ search: next, hash, resetScroll: hash === undefined })
      }
    />
  )
}
