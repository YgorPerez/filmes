import { createFileRoute, notFound } from '@tanstack/react-router'
import { filmSearch } from '#/content/film-action'
import { readFilmPage } from '#/content/film-page'
import { FilmScreen, UnknownFilm } from '#/ui/film-page'

// A film's page (#472), by its IMDb id. An id out of the Catálogo is a
// 404. Its actions post to `/filme/<id>/acao` (#473) and come back here,
// and the loader reads the change.
export const Route = createFileRoute('/_owner/filme/$id')({
  staticData: { wide: true },
  // What the last action did (#473), or why not.
  validateSearch: filmSearch,
  loader: async ({ params }) => {
    const page = await readFilmPage({ data: params.id })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  notFoundComponent: UnknownFilm,
  component: FilmRoute,
})

function FilmRoute() {
  const { page } = Route.useLoaderData()
  const { feito, erro } = Route.useSearch()
  return <FilmScreen page={page} notice={feito} refusal={erro} />
}
