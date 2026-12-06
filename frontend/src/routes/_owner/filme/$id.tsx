import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { readFilmPage } from '#/content/film-page'
import { titlePath } from '#/content/paths'
import { FilmScreen, UnknownFilm } from '#/ui/film-page'

// A film's page (#472), by its IMDb id. An id out of the Catálogo is a
// 404; a Série de TV's goes to its `/serie` page (#529).
export const Route = createFileRoute('/_owner/filme/$id')({
  staticData: { wide: true },
  loader: async ({ params }) => {
    const page = await readFilmPage({ data: params.id })
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'show')
      throw redirect({ href: titlePath(page.id, 'show'), statusCode: 301 })
    return { page }
  },
  notFoundComponent: UnknownFilm,
  component: FilmRoute,
})

function FilmRoute() {
  const { page } = Route.useLoaderData()
  return <FilmScreen page={page} />
}
