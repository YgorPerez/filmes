import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFollowList } from '#/content/follows'
import { PROFILE_HEADERS, profilePageNumber } from '#/content/profile'
import { FollowListScreen } from '#/ui/follow-list'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// Whom a Perfil follows (#599, map #459), open to anyone where the
// Perfil is: a closed one, a Pessoa without her own Conta and an unknown
// handle are the 404. Never indexed, like the Perfil.
export const Route = createFileRoute('/u/$handle/seguindo')({
  validateSearch: (search: Record<string, unknown>) => ({
    pagina:
      search.pagina === undefined
        ? undefined
        : profilePageNumber(search.pagina),
  }),
  loaderDeps: ({ search }) => ({ page: search.pagina ?? 1 }),
  loader: async ({ params, deps }) => {
    const page = await readFollowList({
      data: { handle: params.handle, side: 'following', page: deps.page },
    })
    if (page === 'unknown') throw notFound()
    if (page === null) throw new Error('follow list unavailable')
    return { page }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: FollowingNotFound,
  component: FollowingRoute,
})

function FollowingNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function FollowingRoute() {
  const { owner } = Route.useRouteContext()
  const { page } = Route.useLoaderData()
  const screen = (
    <FollowListScreen
      side="following"
      handle={page.profile.handle}
      name={page.profile.name}
      list={page.list}
    />
  )
  return <PublicShell owner={owner}>{screen}</PublicShell>
}
