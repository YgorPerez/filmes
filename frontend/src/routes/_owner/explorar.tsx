import { useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { readExploreLanding } from '#/content/gallery'
import { arrivalsQuery } from '#/ui/social-queries'
import { gallerySearch } from '#/content/gallery-search'
import { arrivalsTab } from '#/ui/social-queries'
import { GalleryScreen } from '#/ui/gallery'
import {
  galleryQuery,
  galleryViewOf,
  nominationSessionsQuery,
  postNominate,
  postSeen,
  postWatchlist,
} from '#/ui/gallery-query'
import { useKeptListPages } from '#/ui/social-queries'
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
  loader: async ({ deps, context: { queryClient }, cause }) => {
    const query = galleryQuery(deps)
    if (
      cause !== 'stay' &&
      queryClient.getQueryData(query.queryKey) === undefined
    ) {
      const { gallery, arrivals, sessions } = await readExploreLanding({
        data: deps,
      })
      queryClient.setQueryData(query.queryKey, {
        pages: [gallery],
        pageParams: [undefined],
      })
      if (arrivals)
        queryClient.setQueryData(
          arrivalsQuery().queryKey,
          (previous) =>
            previous ?? { pages: [arrivals], pageParams: [undefined] },
        )
      queryClient.setQueryData(nominationSessionsQuery().queryKey, sessions)
      return { arrivals: (arrivals?.withServices ?? 0) > 0 }
    }
    if (cause === 'stay')
      queryClient.ensureInfiniteQueryData(query).catch(() => undefined)
    return { arrivals: await arrivalsTab(queryClient) }
  },
  component: ExploreRoute,
  pendingComponent: pendingShape('grid'),
})

declare module '@tanstack/react-router' {
  interface HistoryState {
    searchFilm?: string
  }
}

function ExploreRoute() {
  const router = useRouter()
  const film = useLocation({ select: (location) => location.state.searchFilm })
  const search = Route.useSearch()
  const { arrivals } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  const sessions = useQuery(nominationSessionsQuery()).data ?? []
  const list = useKeptListPages(galleryQuery(search))
  if (list === null) return <PageSkeleton shape="grid" />
  return (
    <GalleryScreen
      sheet={
        search.q
          ? {
              film,
              open: (searchFilm) =>
                void navigate({
                  search,
                  state: { searchFilm },
                  resetScroll: false,
                }),
              close: () => router.history.back(),
            }
          : undefined
      }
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
