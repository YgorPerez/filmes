import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFilmLists, TITLE_HEADERS } from '#/content/film-page'
import { signInPath } from '#/content/login-back'
import { listsPage, titleListsPath } from '#/content/paths'
import { FilmListsScreen } from '#/ui/film-lists-page'
import { UnknownFilm } from '#/ui/film-page'
import { OpenShell } from '#/ui/shell'

// Every public Lista a Série de TV is in (#1174), 50 a page (`?pagina=`), as
// whoever looks may see them. Outside `_owner` and `noindex`, as the film's
// page (#1175). An id out of the Catálogo is the film page's 404.
export const Route = createFileRoute('/serie/$id_/listas')({
  validateSearch: (search: Record<string, unknown>) => ({
    pagina: listsPage(search.pagina),
  }),
  loaderDeps: ({ search }) => ({ page: search.pagina }),
  loader: async ({ params, deps }) => {
    const lists = await readFilmLists({
      data: { id: params.id, page: deps.page },
    })
    if (lists === 'unknown') throw notFound()
    return { lists }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => TITLE_HEADERS,
  notFoundComponent: ShowListsNotFound,
  component: ShowListsRoute,
})

/** The page's frame for whoever looks, at the page's own path. */
function useFrame() {
  const { owner } = Route.useRouteContext()
  const path = titleListsPath(Route.useParams().id, 'show')
  return { owner, path, signIn: signInPath(path) }
}

function ShowListsNotFound() {
  return (
    <OpenShell {...useFrame()}>
      <UnknownFilm />
    </OpenShell>
  )
}

function ShowListsRoute() {
  return (
    <OpenShell {...useFrame()}>
      <FilmListsScreen lists={Route.useLoaderData().lists} />
    </OpenShell>
  )
}
