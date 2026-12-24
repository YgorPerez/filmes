import { kindSlot } from '@filmes/finder/kind-choices'
import { catalogPreferences } from '#/ui/catalog-preferences'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import {
  type QueryClient,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query'
import {
  createFileRoute,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import {
  readExploreLanding,
  readReleases,
  readReleasesPreview,
} from '#/content/gallery'
import {
  exploreList,
  exploreRouteSearch,
  highlightOf,
  releasesOf,
  type ExploreRouteSearch,
  type ReleasesHighlight,
} from '#/content/explore-search'
import {
  importsPath,
  releasesAskForAPessoa,
  visitorReleasesSearch,
} from '#/content/paths'
import { useListPages } from '#/ui/social-queries'
import { arrivalsQuery } from '#/ui/social-queries'
import {
  galleryHref,
  gallerySearch,
  ratingModeHref,
  type GallerySearch,
  type RatingModeSearch,
  visitorSearch,
  asksForAPessoa,
} from '#/content/gallery-search'
import { arrivalsTab } from '#/ui/social-queries'
import { FilmSheetHost, GalleryScreen, SlowRead } from '#/ui/gallery'
import {
  ratingModeQuery,
  galleryQuery,
  galleryViewOf,
  nominationSessionsQuery,
  postNominate,
  cardSends,
} from '#/ui/gallery-query'
import { useKeptListPages } from '#/ui/social-queries'
import { GridRateHost } from '#/ui/grid-rate-host'
import { PageSkeleton } from '#/ui/page-skeleton'
import { loginBack } from '#/content/paths'
import { openPageHeaders } from '#/content/open-page'
import { OpenPage, OpenPageFailed, OpenPagePending } from '#/ui/open-page'
import { useVisitorSignIn } from '#/ui/visitor-sign-in'
import { adminPushAlert } from '#/content/push-alert'
import { readExplorePreview } from '#/content/explore-preview'
import { previewHead } from '#/ui/route-head'

// The page where she rates for another Pessoa loads only then (#1977):
// Explorar's own navigation stays within its network budget.
const RatingMode = import.meta.env.SSR
  ? (await import('#/ui/ratings')).RatingMode
  : lazy(async () => ({
      default: (await import('#/ui/ratings')).RatingMode,
    }))

// The Lançamentos and Chegou load only when their Destaque is on (#2715):
// the plain Explorar keeps within its network budget.
const Releases = import.meta.env.SSR
  ? (await import('#/ui/shelf-page')).Releases
  : lazy(async () => ({
      default: (await import('#/ui/shelf-page')).Releases,
    }))
const ArrivalsScreen = import.meta.env.SSR
  ? (await import('#/ui/arrivals')).ArrivalsScreen
  : lazy(async () => ({
      default: (await import('#/ui/arrivals')).ArrivalsScreen,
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
// before. Dar notas is a Dono's: a visitor goes to Entrar. It is a state of
// whichever list is on (#3174, `GridRateHost`): the loader and the lists
// read the address without it (`exploreList`), so turning it on or off reads
// nothing.
//
// Its link preview (#2064), built in the loader as a visitor reads the page,
// on the server only: a bot runs no JavaScript, and a change of filters in
// the browser asks nothing more.
//
// Lançamentos and Chegou are Destaques (#2715): `?destaque=lancamentos`, with
// the Lançamentos' filters (#1543), and `?destaque=chegou`, a Dono's, show
// their lists under the same header; `/lancamentos` and `/chegou` lead here
// (301).

export const Route = createFileRoute('/explorar')({
  validateSearch: exploreRouteSearch,
  loaderDeps: ({ search }) => exploreList(search),
  beforeLoad: ({ context: { owner }, location, search }) => {
    if (owner) return ownRating(search, owner.person)
    const destaque = highlightOf(search)
    if (destaque === 'lancamentos' && !search.avaliar) {
      const releases = releasesOf(search as ReleasesHighlight)
      // A visitor's address says only what she reads.
      if (releasesAskForAPessoa(releases))
        throw redirect({
          to: '/explorar',
          search: { destaque, ...visitorReleasesSearch(releases) },
          replace: true,
        })
      return
    }
    if (destaque === 'chegou' || search.avaliar)
      throw redirect({
        to: '/entrar',
        search: {
          recusa: undefined,
          conta: undefined,
          voltar: loginBack(location.href),
        },
      })
    // A visitor's address says only what she reads (`visitorSearch`).
    if (!('destaque' in search) && asksForAPessoa(search))
      throw redirect({
        to: '/explorar',
        search: visitorSearch(search),
        replace: true,
      })
  },
  loader: async ({ deps, context: { owner, queryClient }, cause }) => {
    const alert = adminPushAlert(owner, queryClient)
    if ('destaque' in deps)
      return deps.destaque === 'lancamentos'
        ? releasesLoad(deps, owner !== null, queryClient, alert)
        : arrivalsLoad(queryClient, alert)
    const arrivals = deps.avaliar
      ? ratingModeArrivals(deps, queryClient)
      : catalogArrivals(deps, owner?.person, queryClient, cause === 'stay')
    const preview =
      import.meta.env.SSR && !deps.avaliar
        ? readExplorePreview({ data: deps }).catch(() => [])
        : []
    const [shown, tab, meta] = await Promise.all([alert, arrivals, preview])
    return { arrivals: tab, alert: shown, meta, releases: null }
  },
  head: previewHead,
  headers: ({ match }) => openPageHeaders(match.context.owner),
  component: ExploreRoute,
  pendingComponent: OpenPagePending,
  errorComponent: OpenPageFailed,
})

/** Old addresses of a Dono's own Dar notas: her slug as the `pessoa`, and
 * the Sagas shelf, which is in Importar (#3174). */
function ownRating(search: ExploreRouteSearch, person: string) {
  if ('destaque' in search || !search.avaliar) return
  const { pessoa, sagas, ...rest } = search
  if (pessoa !== undefined && pessoa !== person) return
  if (sagas) throw redirect({ href: importsPath(person, true), replace: true })
  if (pessoa) throw redirect({ href: ratingModeHref(rest), replace: true })
}

/** The Lançamentos with Chegou's Destaque and the link preview of the
 * Lançamentos (#2065). */
async function releasesLoad(
  search: ReleasesHighlight,
  owner: boolean,
  queryClient: QueryClient,
  alert: ReturnType<typeof adminPushAlert>,
) {
  const releases = releasesOf(search)
  const preview = import.meta.env.SSR
    ? readReleasesPreview({ data: releases }).catch(() => [])
    : []
  const [page, arrivals, shown, meta] = await Promise.all([
    readReleases({ data: releases }),
    owner && arrivalsTab(queryClient),
    alert,
    preview,
  ])
  return { arrivals, alert: shown, meta, releases: page }
}

/** Chegou's first page (#1176): a page that failed to open keeps nothing
 * for the next visit. */
async function arrivalsLoad(
  queryClient: QueryClient,
  alert: ReturnType<typeof adminPushAlert>,
) {
  const query = arrivalsQuery()
  const [list, shown] = await Promise.all([
    queryClient.ensureInfiniteQueryData(query),
    alert,
  ])
  if (list.pages[0] === null) {
    queryClient.removeQueries({ queryKey: query.queryKey })
    throw new Error('arrivals unavailable')
  }
  return { arrivals: true, alert: shown, meta: [], releases: null }
}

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
      {'pessoa' in search && search.avaliar ? (
        <Suspense fallback={<PageSkeleton shape="grid" />}>
          <RatingModeRoute key={search.pessoa} search={search} />
        </Suspense>
      ) : (
        <Rateable search={search}>
          {'destaque' in search ? (
            <Suspense fallback={<PageSkeleton shape="grid" />}>
              {search.destaque === 'lancamentos' ? (
                <ReleasesRoute search={search} />
              ) : (
                <ArrivalsRoute />
              )}
            </Suspense>
          ) : (
            <CatalogRoute search={search} />
          )}
        </Rateable>
      )}
    </OpenPage>
  )
}

/** Dar notas over the list on (#3174), in place; a visitor has none. */
function Rateable({
  search,
  children,
}: {
  search: ExploreRouteSearch
  children: ReactNode
}) {
  const { owner } = Route.useRouteContext()
  const navigate = useNavigate({ from: Route.fullPath })
  if (!owner) return children
  const list = exploreList(search)
  return (
    <GridRateHost
      owner={owner}
      search={search}
      onToggle={() =>
        void navigate({
          search: search.avaliar ? list : { avaliar: 1, ...list },
          state: { catalogEdited: true },
          resetScroll: false,
        })
      }
    >
      {children}
    </GridRateHost>
  )
}

/** Another list's query, which keeps Dar notas as it is. */
function useKeptRate() {
  const { avaliar } = Route.useSearch()
  return <const S extends object>(next: S): S & { avaliar?: 1 } =>
    avaliar ? { avaliar, ...next } : next
}

/** Explorar's grid. A visitor's (#2061) has the same props: under her
 * frame (`VisitorSignIn`) the posters and the sheet show Entrar instead of
 * what writes, and she has no Sessions to read. */
function CatalogRoute({ search: address }: { search: RatingModeSearch }) {
  // The list's own filters: Dar notas is not one of them.
  const search = gallerySearch(address)
  const kept = useKeptRate()
  const { owner } = Route.useRouteContext()
  const visitor = useVisitorSignIn() !== null
  const router = useRouter()
  // The pending destination has no searchFilm. Keep the sheet with the
  // current results until the new route actually opens.
  const film = useRouterState({
    select: ({ resolvedLocation }) => resolvedLocation?.state.searchFilm,
  })
  const { arrivals } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  const person = Route.useRouteContext().owner?.person
  const edited = useLocation({
    select: (location) => location.state.catalogEdited,
  })
  const bare = Object.keys(address).length === 0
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
      if (kindSlot(next) !== kindSlot(search))
        next = { ...preferences.read(next), q: search.q }
      preferences.save(next)
    }
    void navigate({
      search: kept(next),
      replace,
      state: { catalogEdited: true },
    })
  }

  function handleOpenFilm(searchFilm: string) {
    void navigate({
      search: address,
      state: { searchFilm },
      resetScroll: false,
    })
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
      sends={owner ? cardSends(owner.person) : undefined}
    />
  )
}

function RatingModeRoute({ search }: { search: RatingModeSearch }) {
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

/** The Lançamentos under Explorar's header (#2715). */
function ReleasesRoute({ search }: { search: ReleasesHighlight }) {
  const { releases, arrivals } = Route.useLoaderData()
  const person = Route.useRouteContext().owner?.person
  const navigate = useNavigate({ from: Route.fullPath })
  const kept = useKeptRate()
  return (
    <FilmSheetHost sends={person ? cardSends(person) : undefined}>
      <Releases
        page={releases}
        search={releasesOf(search)}
        arrivals={arrivals}
        onSearch={(next) =>
          void navigate({ search: kept({ destaque: 'lancamentos', ...next }) })
        }
      />
    </FilmSheetHost>
  )
}

/** Chegou under Explorar's header (#2715): what arrived on the Serviços
 * of her Casas, a page at a time (#895). */
function ArrivalsRoute() {
  const kept = useKeptRate()
  const navigate = useNavigate({ from: Route.fullPath })
  const list = useListPages(arrivalsQuery())
  // Filtros over Chegou are the Galeria's (#2970): their options come with
  // its first page, read once she opens them.
  const [filtering, setFiltering] = useState(false)
  const gallery = useInfiniteQuery({
    ...galleryQuery({}, Route.useRouteContext().owner?.person),
    enabled: filtering,
  }).data?.pages[0]
  const read = list.pages.filter((page) => page !== null)
  const first = read[0]
  return (
    <FilmSheetHost>
      <ArrivalsScreen
        page={{
          items: read.flatMap((p) => p.items),
          next: read.at(-1)?.next ?? null,
          households: first?.households ?? 0,
          withServices: first?.withServices ?? 0,
        }}
        more={list}
        onSearch={(next) => void navigate({ search: kept(next) })}
        options={gallery?.options}
        onFilters={() => setFiltering(true)}
      />
    </FilmSheetHost>
  )
}
