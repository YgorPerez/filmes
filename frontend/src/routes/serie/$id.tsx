import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import {
  readFilmPage,
  readFilmSocial,
  readTitleFrame,
  readWatchProviders,
  TITLE_HEADERS,
} from '#/content/film-page'
import { signInPath } from '#/content/login-back'
import { titlePath } from '#/content/paths'
import { readShowDone, showSearch } from '#/content/show-progress'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from '#/ui/film-page'
import { OpenShell } from '#/ui/shell'

// A Série de TV's page (#529), by its IMDb id: the film page with the
// seasons and the Dono's progress. A film's id goes to its `/filme` page;
// an id out of the Catálogo is a 404. A marking made here comes back with
// what it did in the query (`showSearch`). Outside `_owner` (#1175), as
// the film's: a visitor reads the Catálogo's part, and it is `noindex`.
export const Route = createFileRoute('/serie/$id')({
  validateSearch: showSearch,
  loader: async ({ params, context: { owner } }) => {
    const [page, providers, social, [alert, origin]] = await Promise.all([
      readFilmPage({ data: params.id }),
      readWatchProviders({ data: params.id }),
      readFilmSocial({ data: params.id }),
      readTitleFrame(owner),
    ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'film')
      throw redirect({ href: titlePath(page.id, 'film'), statusCode: 301 })
    return { page, providers, social, alert, origin }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => TITLE_HEADERS,
  pendingComponent: ShowPending,
  notFoundComponent: ShowNotFound,
  component: ShowRoute,
})

/** The page's frame for whoever looks, at the series' own path. */
function useFrame() {
  const { owner } = Route.useRouteContext()
  const path = titlePath(Route.useParams().id, 'show')
  return { owner, path, signIn: signInPath(path) }
}

function ShowPending() {
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} signIn={signIn}>
      <FilmScreenSkeleton visitor={!owner} />
    </OpenShell>
  )
}

function ShowNotFound() {
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} signIn={signIn}>
      <UnknownFilm />
    </OpenShell>
  )
}

function ShowRoute() {
  const { page, providers, social, alert, origin } = Route.useLoaderData()
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} alert={alert} signIn={signIn}>
      <FilmScreen
        page={page}
        providers={providers}
        social={social}
        done={readShowDone(Route.useSearch())}
        address={`${origin}${path}`}
        visitor={!owner}
      />
    </OpenShell>
  )
}
