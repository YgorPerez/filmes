import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/profile'
import { FollowListScreen, FollowListSkeleton } from '#/ui/follow-list'
import { useListPages } from '#/ui/kit/infinite-list'
import { followListQuery, followListView } from '#/ui/social-queries'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// Who follows a Perfil (#599, map #459), open to anyone where the
// Perfil is: a closed one, a Pessoa without her own Conta and an unknown
// handle are the 404. Never indexed, like the Perfil. The list grows as it
// scrolls (#895, map #887); an old link with `?pagina=` opens the first page.
export const Route = createFileRoute('/u/$handle/seguidores')({
  loader: async ({ params, context }) => {
    const query = followListQuery(params.handle, 'followers')
    const list = await context.queryClient.ensureInfiniteQueryData(query)
    const first = list.pages[0] ?? null
    if (first === 'unknown' || first === null)
      context.queryClient.removeQueries({ queryKey: query.queryKey })
    if (first === 'unknown') throw notFound()
    if (first === null) throw new Error('follow list unavailable')
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: FollowersNotFound,
  pendingComponent: FollowersPending,
  component: FollowersRoute,
})

function FollowersNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function FollowersPending() {
  return (
    <PublicShell
      owner={Route.useRouteContext().owner}
      handle={Route.useParams().handle}
    >
      <FollowListSkeleton />
    </PublicShell>
  )
}

function FollowersRoute() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const list = useListPages(followListQuery(handle, 'followers'))
  const view = followListView(list.pages)
  if (view === null) return null
  const screen = (
    <FollowListScreen
      side="followers"
      handle={view.profile.handle}
      name={view.profile.name}
      list={view.list}
      more={list}
      own={owner?.person === view.profile.handle}
    />
  )
  return (
    <PublicShell owner={owner} handle={handle}>
      {screen}
    </PublicShell>
  )
}
