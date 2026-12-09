import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFilmLists } from '#/content/film-page'
import { listsPage } from '#/content/paths'
import { FilmListsScreen } from '#/ui/film-lists-page'
import { UnknownFilm } from '#/ui/film-page'

// Every public Lista a Série de TV is in (#1174), 50 a page (`?pagina=`), as the
// logged-in Pessoa may see them. An id out of the Catálogo is the film
// page's 404.
export const Route = createFileRoute('/_owner/serie/$id_/listas')({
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
  notFoundComponent: UnknownFilm,
  component: ShowListsRoute,
})

function ShowListsRoute() {
  return <FilmListsScreen lists={Route.useLoaderData().lists} />
}
