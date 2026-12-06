import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFilmPage } from '#/content/film-page'
import { FilmScreen, UnknownFilm } from '#/ui/film-page'

// A film's page (#472), by its IMDb id. An id out of the Catálogo is a
// 404.
export const Route = createFileRoute('/_owner/filme/$id')({
  staticData: { wide: true },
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
  return <FilmScreen page={page} />
}
