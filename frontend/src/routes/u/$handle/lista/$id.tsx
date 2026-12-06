import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/profile'
import { readPublicList } from '#/content/lists'
import { FilmListScreen } from '#/ui/film-list'
import { PublicNotFound, PublicShell } from '#/ui/shell'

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
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function PublicListRoute() {
  const { owner } = Route.useRouteContext()
  return (
    <PublicShell owner={owner}>
      <FilmListScreen {...Route.useLoaderData()} />
    </PublicShell>
  )
}
