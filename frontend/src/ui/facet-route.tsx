import {
  useLoaderData,
  useMatch,
  useNavigate,
  useRouteContext,
  useSearch,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { facetGallery, facetHref } from '@filmes/finder/facet-page'
import { facetSearch } from '@filmes/finder/facet-search'
import { signInPath } from '#/content/paths'
import { FACET_KINDS, type FacetLoaded } from './facet-load'
import { FacetScreen, UnknownFacet } from './facet-screen'
import { galleryQuery, galleryViewOf } from './gallery-query'
import { LoadFailed } from './lost-page'
import { pendingShape } from './page-pending'
import { PageSkeleton } from './page-skeleton'
import { OpenShell } from './shell'
import { useKeptListPages } from './social-queries'

// What the three routes of the page of a studio, a country or a language share (#3817). Their options, which the entry
// chunk carries, are in `facet-page-route.ts`, and their loader in `facet-load.ts`.

/** The page of the address, for whoever looks. */
function useFacet() {
  const { owner = null } = useRouteContext({ strict: false })
  const facet = useMatch({
    strict: false,
    select: ({ routeId, params }) => ({
      kind: FACET_KINDS[routeId ?? ''] ?? 'studio',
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
  const { page, origin } = useLoaderData({ strict: false }) as FacetLoaded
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
