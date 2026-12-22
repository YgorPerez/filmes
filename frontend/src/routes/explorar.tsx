import { catalogPreferences } from '#/ui/catalog-preferences'
import { lazy, Suspense, useEffect } from 'react'
import { type QueryClient, useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { readExploreLanding } from '#/content/gallery'
import { arrivalsQuery } from '#/ui/social-queries'
import {
  exploreSearch,
  galleryHref,
  type GallerySearch,
  type RatingModeSearch,
  visitorSearch,
  asksForAPessoa,
} from '#/content/gallery-search'
import { arrivalsTab } from '#/ui/social-queries'
import { GalleryScreen, SlowRead } from '#/ui/gallery'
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
import { loginBack } from '#/content/paths'
import { openPageHeaders } from '#/content/open-page'
import { OpenPage, OpenPageFailed, OpenPagePending } from '#/ui/open-page'
import { useVisitorSignIn } from '#/ui/visitor-sign-in'
import { adminPushAlert } from '#/content/push-alert'
import { readExplorePreview } from '#/content/explore-preview'
import { previewHead } from '#/ui/route-head'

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
//
// Its link preview (#2064), built in the loader as a visitor reads the page,
// on the server only: a bot runs no JavaScript, and a change of filters in
// the browser asks nothing more.

export const Route = createFileRoute('/explorar')({
  validateSearch: exploreSearch,
  loaderDeps: ({ search }) => search,
  beforeLoad: ({ context: { owner }, location, search }) => {
    if (owner) return
    if (search.avaliar)
      throw redirect({
        to: '/entrar',
        search: {
          recusa: undefined,
          conta: undefined,
          voltar: loginBack(location.href),
        },
      })
    // A visitor's address says only what she reads (`visitorSearch`).
    if (asksForAPessoa(search))
      throw redirect({
        to: '/explorar',
        search: visitorSearch(search),
        replace: true,
      })
  },
  loader: async ({ deps, context: { owner, queryClient }, cause }) => {
    const alert = adminPushAlert(owner, queryClient)
    const arrivals = deps.avaliar
      ? ratingModeArrivals(deps, queryClient)
      : catalogArrivals(deps, owner?.person, queryClient, cause === 'stay')
    const preview =
      import.meta.env.SSR && !deps.avaliar
        ? readExplorePreview({ data: deps }).catch(() => [])
        : []
    const [shown, tab, meta] = await Promise.all([alert, arrivals, preview])
    return { arrivals: tab, alert: shown, meta }
  },
  head: previewHead,
  headers: ({ match }) => openPageHeaders(match.context.owner),
  component: ExploreRoute,
  pendingComponent: OpenPagePending,
  errorComponent: OpenPageFailed,
})

async function ratingModeArrivals(
  search: RatingModeSearch,
  queryClient: QueryClient,
) {
  await queryClient.ensureInfiniteQueryData(ratingModeQuery(search))
  return arrivalsTab(queryClient)
}

/** The grid's data, and whether Chegou has a tab: on coming in, the landing
 * read in one go (the first page, Chegou and, for a Dono, her open
 * Sessions); on a change of filters (`stay`), the page stays and the grid
 * fetches (#1040). */
async function catalogArrivals(
  search: GallerySearch,
  owner: string | undefined,
  queryClient: QueryClient,
  stay: boolean,
) {
  const query = galleryQuery(search, owner)
  if (stay) queryClient.ensureInfiniteQueryData(query).catch(() => undefined)
  if (stay || queryClient.getQueryData(query.queryKey) !== undefined)
    return !!owner && arrivalsTab(queryClient)
  const { gallery, arrivals, sessions } = await readExploreLanding({
    data: search,
  })
  queryClient.setQueryData(query.queryKey, {
    pages: [gallery],
    pageParams: [undefined],
  })
  if (arrivals)
    queryClient.setQueryData(
      arrivalsQuery().queryKey,
      (previous) => previous ?? { pages: [arrivals], pageParams: [undefined] },
    )
  if (owner)
    queryClient.setQueryData(nominationSessionsQuery().queryKey, sessions)
  return (arrivals?.withServices ?? 0) > 0
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    searchFilm?: string
    catalogEdited?: boolean
  }
}

function ExploreRoute() {
  const search = Route.useSearch()
  const { alert } = Route.useLoaderData()
  return (
    <OpenPage alert={alert}>
      {search.avaliar ? (
        <Suspense fallback={<PageSkeleton shape="grid" />}>
          <RatingModeRoute key={search.pessoa} />
        </Suspense>
      ) : (
        <CatalogRoute />
      )}
    </OpenPage>
  )
}

/** Explorar's grid. A visitor's (#2061) has the same props: under her
 * frame (`VisitorSignIn`) the posters and the sheet show Entrar instead of
 * what writes, and she has no Sessions to read. */
function CatalogRoute() {
  const { owner } = Route.useRouteContext()
  const visitor = useVisitorSignIn() !== null
  const router = useRouter()
  // The pending destination has no searchFilm. Keep the sheet with the
  // current results until the new route actually opens.
  const film = useRouterState({
    select: ({ resolvedLocation }) => resolvedLocation?.state.searchFilm,
  })
  const search = Route.useSearch()
  const { arrivals } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  const person = Route.useRouteContext().owner?.person
  const edited = useLocation({
    select: (location) => location.state.catalogEdited,
  })
  const bare = Object.keys(search).length === 0
  useEffect(() => {
    if (!person || !bare || edited) return
    const saved = catalogPreferences(person).last()
    if (Object.keys(saved).length)
      void navigate({ search: saved, replace: true })
  }, [bare, edited, navigate, person])

  function handleSearch(next: GallerySearch, replace = false) {
    if (
      person &&
      galleryHref({ ...next, q: undefined }) !==
        galleryHref({ ...search, q: undefined })
    ) {
      const preferences = catalogPreferences(person)
      if (next.tipo !== search.tipo)
        next = { ...preferences.read(next.tipo), q: search.q }
      preferences.save(next)
    }
    void navigate({ search: next, replace, state: { catalogEdited: true } })
  }

  function handleOpenFilm(searchFilm: string) {
    void navigate({ search, state: { searchFilm }, resetScroll: false })
  }
  const sessions =
    useQuery({ ...nominationSessionsQuery(), enabled: !visitor }).data ?? []
  const { list, failed, slow, retry } = useKeptListPages(
    galleryQuery(search, person),
  )
  // A read that failed or takes long says so, with Tentar de novo, never a
  // skeleton for good (#2710).
  if (list === null)
    return failed ? (
      <GalleryScreen
        gallery={null}
        search={search}
        arrivals={arrivals}
        onRetry={retry}
      />
    ) : (
      <>
        {slow && (
          <div className="mx-auto w-full max-w-page px-4 pt-4 min-[900px]:max-w-wide">
            <SlowRead onRetry={retry} />
          </div>
        )}
        <PageSkeleton shape="grid" />
      </>
    )
  return (
    <GalleryScreen
      slow={slow}
      onRetry={retry}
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
      onSearch={handleSearch}
      arrivals={arrivals}
      sessions={sessions}
      sendNominate={postNominate}
      sendSeen={postSeen(owner?.person)}
      sendWatchlist={postWatchlist(owner?.person)}
    />
  )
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
