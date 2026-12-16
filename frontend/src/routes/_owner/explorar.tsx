import { SagaPicker } from '#/ui/film-lookup'
import { useOwnerSagas } from '#/ui/my-taste-queries'
import { useState } from 'react'
import { GalleryRatingScreen } from '#/ui/ratings'
import { useListPages } from '#/ui/social-queries'
import { useLeaveQuestion } from '#/ui/mutation-submit'
import { useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { readExploreLanding } from '#/content/gallery'
import { arrivalsQuery } from '#/ui/social-queries'
import { exploreSearch } from '#/content/gallery-search'
import { arrivalsTab } from '#/ui/social-queries'
import { GalleryScreen } from '#/ui/gallery'
import {
  ratingModeQuery,
  GALLERY_RATING,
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
  validateSearch: exploreSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context: { queryClient }, cause }) => {
    if (deps.avaliar) {
      await queryClient.ensureInfiniteQueryData(ratingModeQuery(deps))
      return { arrivals: await arrivalsTab(queryClient) }
    }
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
  const search = Route.useSearch()
  return search.avaliar ? (
    <RatingModeRoute key={search.pessoa} />
  ) : (
    <CatalogRoute />
  )
}
function CatalogRoute() {
  const router = useRouter()
  const film = useLocation({ select: (location) => location.state.searchFilm })
  const search = Route.useSearch()
  const { arrivals } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  function handleOpenFilm(searchFilm: string) {
    void navigate({ search, state: { searchFilm }, resetScroll: false })
  }
  const sessions = useQuery(nominationSessionsQuery()).data ?? []
  const list = useKeptListPages(galleryQuery(search))
  if (list === null) return <PageSkeleton shape="grid" />
  return (
    <GalleryScreen
      sheet={
        search.q
          ? {
              film,
              onOpen: handleOpenFilm,
              onClose: () => router.history.back(),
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
function RatingModeRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const list = useListPages(ratingModeQuery(search))
  // Leaving by one of the app's links with a draft asks first (#968); a
  // filter stays on this page and keeps the draft.
  const onUnsaved = useLeaveQuestion(
    GALLERY_RATING.leave,
    (next) => String(next.avaliar) !== '1' || next.pessoa !== search.pessoa,
  )
  const first = list.pages[0] ?? { kind: 'unavailable' as const }
  // The opened saga's films, counted in the Pronto bar (#1513).
  const [sagaPending, setSagaPending] = useState(0)
  const sagas = useOwnerSagas(
    first.kind === 'page' && !first.self ? first.person : undefined,
  )
  return (
    <GalleryRatingScreen
      arrivals={Route.useLoaderData().arrivals}
      view={first}
      gallery={galleryViewOf(
        list.pages.map((page) => (page?.kind === 'page' ? page.gallery : null)),
      )}
      more={list}
      search={search}
      onSearch={(next, replace) =>
        navigate({ search: { ...next, avaliar: 1 }, replace })
      }
      onUnsaved={onUnsaved}
      sagas={
        first.kind === 'page' && (
          <SagaPicker
            key={first.person}
            {...sagas}
            name={first.self ? undefined : first.name}
            stayOnPage
            onPending={setSagaPending}
          />
        )
      }
      sagaPending={sagaPending}
    />
  )
}
