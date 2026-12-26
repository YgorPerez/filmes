import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/owner'
import { FollowListPage, FollowListPending } from '#/ui/profile'
import { PublicNotFound } from '#/ui/shell'
import { useListPages } from '#/ui/cursor-list'
import {
  followListQuery,
  followListView,
  loadFollowList,
} from '#/ui/social-queries'
import { noindexHead } from '#/ui/route-head'

// Whom a Perfil follows (#599, map #459), open to anyone where the
// Perfil is: a closed one, a Pessoa without her own Conta and an unknown
// handle are the 404. Never indexed, like the Perfil. The list grows as it
// scrolls (#895, map #887); an old link with `?pagina=` opens the first page.
export const Route = createFileRoute('/u/$handle/seguindo')({
  loader: async ({ params, context }) => {
    if (
      !(await loadFollowList(context.queryClient, params.handle, 'following'))
    )
      throw notFound()
  },
  head: noindexHead,
  headers: () => PROFILE_HEADERS,
  notFoundComponent: FollowingNotFound,
  pendingComponent: FollowingPending,
  component: FollowingRoute,
})

function FollowingNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function FollowingPending() {
  const { owner } = Route.useRouteContext()
  return <FollowListPending owner={owner} handle={Route.useParams().handle} />
}

function FollowingRoute() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const more = useListPages(followListQuery(handle, 'following'))
  return (
    <FollowListPage
      side="following"
      owner={owner}
      handle={handle}
      view={followListView(more.pages)}
      more={more}
    />
  )
}
