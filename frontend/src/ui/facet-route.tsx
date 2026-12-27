import {
  useLoaderData,
  useMatch,
  useNavigate,
  useRouteContext,
  useSearch,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { facetHref } from '@filmes/finder/facet-page'
import { facetSearch } from '@filmes/finder/facet-search'
import { loginBack, signInPath } from '#/content/paths'
import { FACET_KINDS, type FacetLoaded, useFacetTitles } from './facet-load'
import { FacetScreen, UnknownFacet } from './facet-screen'
import { LoadFailed } from './lost-page'
import { pendingShape } from './page-pending'
import { PageSkeleton } from './page-skeleton'
import { OpenShell } from './shell'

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

/** The page's frame, at its own path. Entrar comes back to it with its
 * filters (#3808), or without them when they are too long for the login. */
function Frame({ children }: { children: ReactNode }) {
  const { owner, facet } = useFacet()
  const search = useSearch({ strict: false, select: facetSearch })
  const path = facetHref(facet)
  const back = loginBack(facetHref(facet, search)) ?? path
  return (
    <OpenShell owner={owner} path={path} signIn={signInPath(back)}>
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
  const { list, failed, gallery } = useFacetTitles(facet, search, owner?.person)
  if (list === null)
    return failed ? <LoadFailed /> : <PageSkeleton shape="grid" />
  return (
    <FacetScreen
      page={page}
      gallery={gallery}
      more={list}
      pending={list.pending}
      search={search}
      onSearch={(next) => void navigate({ href: facetHref(facet, next) })}
      visitor={!owner}
      origin={origin}
    />
  )
}
