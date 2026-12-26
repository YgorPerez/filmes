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

// Who follows a Perfil (#599, map #459), open to anyone where the
// Perfil is: a closed one, a Pessoa without her own Conta and an unknown
// handle are the 404. Never indexed, like the Perfil. The list grows as it
// scrolls (#895, map #887); an old link with `?pagina=` opens the first page.
export const Route = createFileRoute('/u/$handle/seguidores')({
  loader: async ({ params, context }) => {
    if (
      !(await loadFollowList(context.queryClient, params.handle, 'followers'))
    )
      throw notFound()
  },
  head: noindexHead,
  headers: () => PROFILE_HEADERS,
  notFoundComponent: FollowersNotFound,
  pendingComponent: FollowersPending,
  component: FollowersRoute,
})

function FollowersNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function FollowersPending() {
  const { owner } = Route.useRouteContext()
  return <FollowListPending owner={owner} handle={Route.useParams().handle} />
}

function FollowersRoute() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const more = useListPages(followListQuery(handle, 'followers'))
  return (
    <FollowListPage
      side="followers"
      owner={owner}
      handle={handle}
      view={followListView(more.pages)}
      more={more}
    />
  )
}
