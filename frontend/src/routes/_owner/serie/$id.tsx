import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import {
  readFilmPage,
  readFilmSocial,
  readWatchProviders,
} from '#/content/film-page'
import { titlePath } from '#/content/paths'
import { readShowDone, showSearch } from '#/content/show-progress'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from '#/ui/film-page'

// A Série de TV's page (#529), by its IMDb id: the film page with the
// seasons and the Dono's progress. A film's id goes to its `/filme` page;
// an id out of the Catálogo is a 404. A marking made here comes back with
// what it did in the query (`showSearch`).
export const Route = createFileRoute('/_owner/serie/$id')({
  validateSearch: showSearch,
  loader: async ({ params }) => {
    const [page, providers, social] = await Promise.all([
      readFilmPage({ data: params.id }),
      readWatchProviders({ data: params.id }),
      readFilmSocial({ data: params.id }),
    ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'film')
      throw redirect({ href: titlePath(page.id, 'film'), statusCode: 301 })
    return { page, providers, social }
  },
  pendingComponent: FilmScreenSkeleton,
  notFoundComponent: UnknownFilm,
  component: ShowRoute,
})

function ShowRoute() {
  const { page, providers, social } = Route.useLoaderData()
  return (
    <FilmScreen
      page={page}
      providers={providers}
      social={social}
      done={readShowDone(Route.useSearch())}
    />
  )
}
