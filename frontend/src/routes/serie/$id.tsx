import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import {
  readTitleBundle,
  readTitleFrame,
  TITLE_HEADERS,
} from '#/content/film-page'
import { signInPath, titlePath } from '#/content/paths'
import { readShowDone } from '#/content/show-done'
import { filmSearch } from '#/content/film-search'
import { showSearch } from '#/content/show-search'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from '#/ui/film-screen'
import { OpenShell } from '#/ui/shell'
import { linkPreview } from '#/ui/link-preview'
import { UntilOpen } from '#/ui/lost-page'
import { noindexPreviewHead } from '#/ui/route-head'

// A Série de TV's page (#529), by its IMDb id: the film page with the
// seasons and the Dono's progress. A film's id goes to its `/filme` page;
// an id out of the Catálogo is a 404. A marking made here comes back with
// what it did in the query (`showSearch`). Outside `_owner` (#1175), as
// the film's: a visitor reads the Catálogo's part, and it is `noindex`.
export const Route = createFileRoute('/serie/$id')({
  // What the last marking of an episode did, or the last action on the title.
  validateSearch: (search: Record<string, unknown>) => ({
    ...showSearch(search),
    ...filmSearch(search),
  }),
  loader: async ({ params, context: { owner, queryClient } }) => {
    const [{ page, view, preview }, [alert, origin]] = await Promise.all([
      readTitleBundle({ data: { id: params.id, includeFriends: false } }),
      readTitleFrame(owner, queryClient),
    ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'film')
      throw redirect({ href: titlePath(page.id, 'film'), statusCode: 301 })
    return {
      page,
      view,
      alert,
      origin,
      meta: preview
        ? linkPreview({
            origin,
            path: titlePath(params.id, 'show'),
            ...preview,
          })
        : [],
    }
  },
  // Its link preview (#1995), built in the loader.
  head: noindexPreviewHead,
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
      <UntilOpen>
        <FilmScreenSkeleton visitor={!owner} />
      </UntilOpen>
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
  const { page, view, alert, origin } = Route.useLoaderData()
  const search = Route.useSearch()
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} alert={alert} signIn={signIn}>
      <FilmScreen
        page={page}
        view={view}
        notice={search.feito}
        refusal={search.erro}
        undoUntil={search.ate}
        done={readShowDone(search)}
        season={search.temporada}
        address={`${origin}${path}`}
        visitor={!owner}
      />
    </OpenShell>
  )
}
