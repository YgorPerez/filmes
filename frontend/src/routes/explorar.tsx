import { lazy, Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { readExploreLanding } from '#/content/gallery'
import { arrivalsQuery } from '#/ui/social-queries'
import {
  exploreSearch,
  galleryHref,
  visitorSearch,
} from '#/content/gallery-search'
import { arrivalsTab } from '#/ui/social-queries'
import { GalleryScreen } from '#/ui/gallery'
import {
  ratingModeQuery,
  galleryQuery,
  galleryViewOf,
  nominationSessionsQuery,
  postNominate,
  postSeen,
  postWatchlist,
} from '#/ui/gallery-query'
import { useKeptListPages } from '#/ui/social-queries'
import { PageSkeleton } from '#/ui/page-skeleton'
import { loginBack, signInPath } from '#/content/paths'
import { openPageHeaders } from '#/content/open-page'
import { OpenPage, OpenPagePending } from '#/ui/open-page'
import { openPageAlert } from '#/ui/open-page-alert'

// Dar notas loads only in the rating mode (#1977): Explorar's own
// navigation stays within its network budget.
const RatingMode = import.meta.env.SSR
  ? (await import('#/ui/ratings')).RatingMode
  : lazy(async () => ({
      default: (await import('#/ui/ratings')).RatingMode,
    }))

// Explorar is the Galeria (#556, #1478): the grid of the whole Catálogo,
// with the title search on top and the filters in the address. A change
// of filters or of the search stays on the page (#1040): the loader of
// the same route does not wait for the new list, the header and the bar
// stay, and only the grid waits (`useKeptListPages`). The whole page's
// skeleton is for coming in from elsewhere. Chegou's tab only when one of
// her Casas has Serviços (#1419).
//
// An open page (#2061, map #2059): out of the Dono gate, a visitor reads
// the Catálogo by votes with its filters, in the outside shell, each action
// that writes a link to Entrar that comes back here (`OpenPage`); her
// page may be kept 10 minutes (`openPageHeaders`). A Dono reads it as
// before. Dar notas is a Dono's: a visitor goes to Entrar.

export const Route = createFileRoute('/explorar')({
  validateSearch: exploreSearch,
  loaderDeps: ({ search }) => search,
  beforeLoad: ({ context: { owner }, location, search }) => {
    if (!owner && search.avaliar)
      throw redirect({
        to: '/entrar',
        search: {
          recusa: undefined,
          conta: undefined,
          voltar: loginBack(location.href),
        },
      })
  },
  loader: async ({ deps, context: { owner, queryClient }, cause }) => {
    const alert = openPageAlert(owner, queryClient)
    if (deps.avaliar) {
      await queryClient.ensureInfiniteQueryData(ratingModeQuery(deps))
      return { arrivals: await arrivalsTab(queryClient), alert: await alert }
    }
    const search = owner ? deps : visitorSearch(deps)
    const query = galleryQuery(search)
    if (
      cause !== 'stay' &&
      queryClient.getQueryData(query.queryKey) === undefined
    ) {
      const [{ gallery, arrivals, sessions }, shown] = await Promise.all([
        readExploreLanding({ data: search }),
        alert,
      ])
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
      if (owner)
        queryClient.setQueryData(nominationSessionsQuery().queryKey, sessions)
      return { arrivals: (arrivals?.withServices ?? 0) > 0, alert: shown }
    }
    if (cause === 'stay')
      queryClient.ensureInfiniteQueryData(query).catch(() => undefined)
    return {
      arrivals: owner ? await arrivalsTab(queryClient) : false,
      alert: await alert,
    }
  },
  headers: ({ match }) => openPageHeaders(match.context.owner),
  component: ExploreRoute,
  pendingComponent: ExplorePending,
})

declare module '@tanstack/react-router' {
  interface HistoryState {
    searchFilm?: string
  }
}

function ExploreRoute() {
  const search = Route.useSearch()
  const { owner } = Route.useRouteContext()
  const { alert } = Route.useLoaderData()
  return (
    <OpenPage owner={owner} alert={alert}>
      {search.avaliar ? (
        <Suspense fallback={<PageSkeleton shape="grid" />}>
          <RatingModeRoute key={search.pessoa} />
        </Suspense>
      ) : (
        <CatalogRoute visitor={!owner} />
      )}
    </OpenPage>
  )
}

/** Explorar's grid: a Dono's, or a visitor's (#2061), with the Catálogo's
 * filters alone and Entrar coming back to this very query. */
function CatalogRoute({ visitor }: { visitor: boolean }) {
  const router = useRouter()
  const film = useLocation({ select: (location) => location.state.searchFilm })
  const asked = Route.useSearch()
  const search = visitor ? visitorSearch(asked) : asked
  const { arrivals } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  function handleOpenFilm(searchFilm: string) {
    void navigate({ search, state: { searchFilm }, resetScroll: false })
  }
  const sessions = useQuery({
    ...nominationSessionsQuery(),
    enabled: !visitor,
  }).data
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
      search={search}
      onSearch={(next, replace) => navigate({ search: next, replace })}
      {...(visitor
        ? { signIn: signInPath(galleryHref(search)) }
        : {
            arrivals,
            sessions: sessions ?? [],
            sendNominate: postNominate,
            sendSeen: postSeen,
            sendWatchlist: postWatchlist,
          })}
    />
  )
}

/** Its skeleton while it comes (`OpenPagePending`). */
function ExplorePending() {
  return <OpenPagePending owner={Route.useRouteContext().owner} />
}

function RatingModeRoute() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return (
    <RatingMode
      search={search}
      arrivals={Route.useLoaderData().arrivals}
      onSearch={(next, replace) =>
        navigate({ search: { ...next, avaliar: 1 }, replace })
      }
    />
  )
}
