import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFollowList } from '#/content/follows'
import { PROFILE_HEADERS, profilePageNumber } from '#/content/profile'
import { FollowListScreen } from '#/ui/follow-list'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// Who follows a Perfil (#599, map #459), open to anyone where the
// Perfil is: a closed one, a Pessoa without her own Conta and an unknown
// handle are the 404. Never indexed, like the Perfil.
export const Route = createFileRoute('/u/$handle/seguidores')({
  validateSearch: (search: Record<string, unknown>) => ({
    pagina:
      search.pagina === undefined
        ? undefined
        : profilePageNumber(search.pagina),
  }),
  loaderDeps: ({ search }) => ({ page: search.pagina ?? 1 }),
  loader: async ({ params, deps }) => {
    const page = await readFollowList({
      data: { handle: params.handle, side: 'followers', page: deps.page },
    })
    if (page === 'unknown') throw notFound()
    if (page === null) throw new Error('follow list unavailable')
    return { page }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: FollowersNotFound,
  component: FollowersRoute,
})

function FollowersNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function FollowersRoute() {
  const { owner } = Route.useRouteContext()
  const { page } = Route.useLoaderData()
  const screen = (
    <FollowListScreen
      side="followers"
      handle={page.profile.handle}
      name={page.profile.name}
      list={page.list}
    />
  )
  return <PublicShell owner={owner}>{screen}</PublicShell>
}
