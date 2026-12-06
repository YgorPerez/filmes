import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/profile'
import { readPublicList } from '#/content/lists'
import { FilmListScreen } from '#/ui/film-list'
import { NotFound } from '#/ui/lost'
import { AppShell, OutsideShell } from '#/ui/shell'

// A Lista under her Perfil (#596, map #459), open to anyone, as the Perfil
// is: a visitor reads it in the bar with "filmes" and Entrar, a Dono in the
// app shell. A private Lista, one of a closed Perfil, one under another
// handle and one that does not exist are the same 404. Never indexed.
export const Route = createFileRoute('/u/$handle/lista/$id')({
  loader: async ({ params }) => {
    const page = await readPublicList({
      data: { handle: params.handle, id: params.id },
    })
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('list unavailable')
    return page
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: ListNotFound,
  component: PublicListRoute,
})

/** The pt-BR 404, in the frame of whoever looks. */
function ListNotFound() {
  const { owner } = Route.useRouteContext()
  if (!owner)
    return (
      <OutsideShell>
        <NotFound owner={false} />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path="" alert={null}>
      <NotFound />
    </AppShell>
  )
}

function PublicListRoute() {
  const { owner } = Route.useRouteContext()
  const page = Route.useLoaderData()
  const screen = <FilmListScreen {...page} />
  if (!owner) return <OutsideShell signIn>{screen}</OutsideShell>
  return (
    <AppShell owner={owner} path="" alert={null}>
      {screen}
    </AppShell>
  )
}
