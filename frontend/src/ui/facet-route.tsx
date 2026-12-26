import type { QueryClient } from '@tanstack/react-query'
import {
  notFound,
  redirect,
  useNavigate,
  useParams,
  useRouteContext,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { FacetPage } from '@filmes/engine'
import {
  facetGallery,
  facetHref,
  facetOf,
  facetOfGallery,
  type Facet,
  type FacetKind,
} from '@filmes/finder/facet-page'
import type { FacetSearch } from '@filmes/finder/facet-search'
import { asksForAPessoa, visitorSearch } from '#/content/gallery-search'
import { signInPath } from '#/content/paths'
import { FacetScreen, UnknownFacet } from './facet-screen'
import { facetQuery, galleryQuery, galleryViewOf } from './gallery-query'
import { LoadFailed } from './lost-page'
import { pendingShape } from './page-pending'
import { PageSkeleton } from './page-skeleton'
import { OpenShell } from './shell'
import { useKeptListPages } from './social-queries'

// What the three routes of the page of a studio, a country or a language share (#3817): each route is its address.

/** What the loader is given beside the address. */
type Around = {
  owner: { person: string } | null
  origin: string
  queryClient: QueryClient
}

type Loaded = { page: FacetPage | null; origin: string }

/** The header, with the grid's first page in its query. A change of filters
 * (`stay`) finds the header kept and does not wait for the new grid, which
 * waits in its place. A variant's address goes to the page of the whole, and
 * a visitor's says only what she reads. */
export async function loadFacet(
  asked: Facet,
  search: FacetSearch,
  { owner, origin, queryClient }: Around,
  cause: string,
): Promise<Loaded> {
  const facet = facetOf(asked)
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

type Kind = { kind: FacetKind }

/** The page of the address, for whoever looks: a route gives only its kind. */
function useFacet({ kind }: Kind) {
  const { id = '' } = useParams({ strict: false })
  const { owner = null } = useRouteContext({ strict: false })
  return { owner, facet: { kind, id } }
}

/** The page's frame, at its own path. */
function Frame({ children, ...kind }: Kind & { children: ReactNode }) {
  const { owner, facet } = useFacet(kind)
  const path = facetHref(facet)
  return (
    <OpenShell owner={owner} path={path} signIn={signInPath(path)}>
      {children}
    </OpenShell>
  )
}

const Pending = pendingShape('grid')

export const FacetPending = ({ kind }: Kind) => (
  <Frame kind={kind}>
    <Pending />
  </Frame>
)

export const FacetNotFound = ({ kind }: Kind) => (
  <Frame kind={kind}>
    <UnknownFacet kind={kind} />
  </Frame>
)

type RouteProps = Kind & { data: Loaded; search: FacetSearch }

export const FacetRoute = (props: RouteProps) => (
  <Frame kind={props.kind}>
    <Titles {...props} />
  </Frame>
)

function Titles({ kind, data: { page, origin }, search }: RouteProps) {
  const { owner, facet } = useFacet({ kind })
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
