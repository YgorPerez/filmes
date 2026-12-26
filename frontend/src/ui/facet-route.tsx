import type { QueryClient } from '@tanstack/react-query'
import {
  notFound,
  redirect,
  useLoaderData,
  useMatch,
  useNavigate,
  useRouteContext,
  useSearch,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { FacetPage } from '@filmes/engine'
import {
  facetGallery,
  facetHref,
  facetOf,
  facetOfGallery,
  type FacetKind,
} from '@filmes/finder/facet-page'
import { facetSearch, type FacetSearch } from '@filmes/finder/facet-search'
import { asksForAPessoa, visitorSearch } from '#/content/gallery-search'
import { signInPath } from '#/content/paths'
import { FacetScreen, UnknownFacet } from './facet-screen'
import { facetQuery, galleryQuery, galleryViewOf } from './gallery-query'
import { LoadFailed } from './lost-page'
import { pendingShape } from './page-pending'
import { PageSkeleton } from './page-skeleton'
import { OpenShell } from './shell'
import { useKeptListPages } from './social-queries'

// What the three routes of the page of a studio, a country or a language share (#3817). Their options, which the entry
// chunk carries, are in `facet-page-route.ts`.

/** The page each route is. */
const KINDS: Readonly<Record<string, FacetKind>> = {
  '/estudio/$id': 'studio',
  '/pais/$id': 'country',
  '/idioma/$id': 'language',
}

/** What the loader is given. */
export type FacetAsked = {
  readonly route: { readonly id: string }
  readonly params: { readonly id: string }
  readonly search: FacetSearch
  readonly context: {
    readonly owner: { readonly person: string } | null
    readonly origin: string
    readonly queryClient: QueryClient
  }
  readonly cause: string
}

type Loaded = { page: FacetPage | null; origin: string }

/** The header, with the grid's first page in its query. A change of filters
 * (`stay`) finds the header kept and does not wait for the new grid, which
 * waits in its place. A variant's address goes to the page of the whole, and
 * a visitor's says only what she reads. */
export async function loadFacet({
  route,
  params,
  search,
  context: { owner, origin, queryClient },
  cause,
}: FacetAsked): Promise<Loaded> {
  const facet = facetOf({ kind: KINDS[route.id], id: params.id })
  if (!facet) throw notFound()
  const gallery = facetGallery(search)
  if (!owner && asksForAPessoa(gallery))
    throw redirect({
      href: facetHref(facet, facetOfGallery(visitorSearch(gallery))),
      replace: true,
    })
  const titles = queryClient.ensureInfiniteQueryData(
    galleryQuery(gallery, owner?.person, facet),
  )
  if (cause === 'stay') titles.catch(() => undefined)
  const [page] = await Promise.all([
    queryClient.fetchQuery(facetQuery(facet, owner?.person)),
    cause === 'stay' ? undefined : titles,
  ])
  if (page === 'unknown') throw notFound()
  if (page && page.id !== facet.id)
    throw redirect({ href: facetHref(page, search), replace: true })
  return { page, origin }
}

/** The page of the address, for whoever looks. */
function useFacet() {
  const { owner = null } = useRouteContext({ strict: false })
  const facet = useMatch({
    strict: false,
    select: ({ routeId, params }) => ({
      kind: KINDS[routeId ?? ''] ?? 'studio',
      id: 'id' in params ? String(params.id) : '',
    }),
  })
  return { owner, facet }
}

/** The page's frame, at its own path. */
function Frame({ children }: { children: ReactNode }) {
  const { owner, facet } = useFacet()
  const path = facetHref(facet)
  return (
    <OpenShell owner={owner} path={path} signIn={signInPath(path)}>
      {children}
    </OpenShell>
  )
}

const Pending = pendingShape('grid')

export const FacetPending = () => (
  <Frame>
    <Pending />
  </Frame>
)

export const FacetNotFound = () => (
  <Frame>
    <Unknown />
  </Frame>
)

const Unknown = () => <UnknownFacet kind={useFacet().facet.kind} />

export const FacetRoute = () => (
  <Frame>
    <Titles />
  </Frame>
)

function Titles() {
  const { owner, facet } = useFacet()
  const { page, origin } = useLoaderData({ strict: false }) as Loaded
  const search = useSearch({ strict: false, select: facetSearch })
  const navigate = useNavigate()
  const { list, failed } = useKeptListPages(
    galleryQuery(facetGallery(search), owner?.person, facet),
  )
  if (list === null)
    return failed ? <LoadFailed /> : <PageSkeleton shape="grid" />
  return (
    <FacetScreen
      page={page}
      gallery={galleryViewOf(list.pages)}
      more={list}
      pending={list.pending}
      search={search}
      onSearch={(next) => void navigate({ href: facetHref(facet, next) })}
      visitor={!owner}
      origin={origin}
    />
  )
}
