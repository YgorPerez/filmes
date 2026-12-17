import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import {
  readTitleBundle,
  readTitleFrame,
  TITLE_HEADERS,
} from '#/content/film-page'
import { signInPath, titlePath } from '#/content/paths'
import { readShowDone, showSearch } from '#/content/person-action'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from '#/ui/film-view'
import { OpenShell } from '#/ui/shell'
import { linkPreview } from '#/ui/link-preview'

// A Série de TV's page (#529), by its IMDb id: the film page with the
// seasons and the Dono's progress. A film's id goes to its `/filme` page;
// an id out of the Catálogo is a 404. A marking made here comes back with
// what it did in the query (`showSearch`). Outside `_owner` (#1175), as
// the film's: a visitor reads the Catálogo's part, and it is `noindex`.
export const Route = createFileRoute('/serie/$id')({
  validateSearch: showSearch,
  loader: async ({ params, context: { owner, queryClient } }) => {
    const [{ page, providers, social, preview }, [alert, origin]] =
      await Promise.all([
        readTitleBundle({ data: { id: params.id, includeFriends: false } }),
        readTitleFrame(owner, queryClient),
      ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'film')
      throw redirect({ href: titlePath(page.id, 'film'), statusCode: 301 })
    return { page, providers, social, preview, alert, origin }
  },
  // Its link preview (#1995): the Catálogo's part, the same for a visitor
  // and a Dono; without the page, the site's.
  head: ({ match, params, loaderData }) => ({
    meta: [
      { name: 'robots', content: 'noindex' },
      ...(loaderData?.preview
        ? linkPreview({
            origin: match.context.origin,
            path: titlePath(params.id, 'show'),
            ...loaderData.preview,
          })
        : []),
    ],
  }),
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
