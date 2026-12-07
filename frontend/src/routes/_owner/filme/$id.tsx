import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { filmSearch } from '#/content/film-action'
import { readFilmPage, readFriendsWatched } from '#/content/film-page'
import { titlePath } from '#/content/paths'
import { FilmScreen, UnknownFilm } from '#/ui/film-page'
import { pendingShape } from '#/ui/page-skeleton'

// A film's page (#472), by its IMDb id, with "Amigos que viram" (#600).
// An id out of the Catálogo is a 404; a Série de TV's goes to its `/serie`
// page (#529). Its actions post to
// `/filme/<id>/acao` (#473) and come back here, and the loader reads the
// change.
export const Route = createFileRoute('/_owner/filme/$id')({
  // What the last action did (#473), or why not.
  validateSearch: filmSearch,
  loader: async ({ params }) => {
    const [page, friends] = await Promise.all([
      readFilmPage({ data: params.id }),
      readFriendsWatched({ data: params.id }),
    ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'show')
      throw redirect({ href: titlePath(page.id, 'show'), statusCode: 301 })
    return { page, friends }
  },
  notFoundComponent: UnknownFilm,
  component: FilmRoute,
  pendingComponent: pendingShape('film'),
})

function FilmRoute() {
  const { page, friends } = Route.useLoaderData()
  const { feito, erro } = Route.useSearch()
  return (
    <FilmScreen page={page} friends={friends} notice={feito} refusal={erro} />
  )
}
