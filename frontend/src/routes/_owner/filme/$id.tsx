import { createFileRoute, notFound } from '@tanstack/react-router'
import { readFilmPage, readFriendsWatched } from '#/content/film-page'
import { FilmScreen, UnknownFilm } from '#/ui/film-page'

// A film's page (#472), by its IMDb id, with "Amigos que viram" (#600).
// An id out of the Catálogo is a 404.
export const Route = createFileRoute('/_owner/filme/$id')({
  staticData: { wide: true },
  loader: async ({ params }) => {
    const [page, friends] = await Promise.all([
      readFilmPage({ data: params.id }),
      readFriendsWatched({ data: params.id }),
    ])
    if (page === 'unknown') throw notFound()
    return { page, friends }
  },
  notFoundComponent: UnknownFilm,
  component: FilmRoute,
})

function FilmRoute() {
  const { page, friends } = Route.useLoaderData()
  return <FilmScreen page={page} friends={friends} />
}
