import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { filmSearch } from '#/content/person-action'
import {
  readTitleBundle,
  readTitleFrame,
  TITLE_HEADERS,
} from '#/content/film-page'
import { signInPath, titlePath } from '#/content/paths'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from '#/ui/film-view'
import { OpenShell } from '#/ui/shell'
import { linkPreview } from '#/ui/link-preview'

// A film's page (#472), by its IMDb id, with "Amigos que viram" (#600)
// and Onde assistir (#990); while it loads, its skeleton.
// An id out of the Catálogo is a 404; a Série de TV's goes to its `/serie`
// page (#529). Its actions post to
// `/filme/<id>/acao` (#473) and come back here, and the loader reads the
// change. Outside `_owner` (#1175): anyone opens it. A Dono reads it in the
// app shell, as before; a visitor reads the Catálogo's part in the outside
// shell, with Entrar leading back here. Never indexed (`noindex`, in the
// head and the header).
export const Route = createFileRoute('/filme/$id/')({
  // What the last action did (#473), or why not.
  validateSearch: filmSearch,
  loader: async ({ params, context: { owner, queryClient } }) => {
    const [{ page, friends, providers, social, preview }, [alert, origin]] =
      await Promise.all([
        readTitleBundle({ data: { id: params.id, includeFriends: true } }),
        readTitleFrame(owner, queryClient),
      ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'show')
      throw redirect({ href: titlePath(page.id, 'show'), statusCode: 301 })
    return { page, friends, providers, social, preview, alert, origin }
  },
  // Its link preview (#1995): the Catálogo's part, the same for a visitor
  // and a Dono; without the page, the site's.
  head: ({ match, params, loaderData }) => ({
    meta: [
      { name: 'robots', content: 'noindex' },
      ...(loaderData?.preview
        ? linkPreview({
            origin: match.context.origin,
            path: titlePath(params.id, 'film'),
            ...loaderData.preview,
          })
        : []),
    ],
  }),
  headers: () => TITLE_HEADERS,
  pendingComponent: FilmPending,
  notFoundComponent: FilmNotFound,
  component: FilmRoute,
})

/** The page's frame for whoever looks, at the film's own path. */
function useFrame() {
  const { owner } = Route.useRouteContext()
  const path = titlePath(Route.useParams().id, 'film')
  return { owner, path, signIn: signInPath(path) }
}

function FilmPending() {
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} signIn={signIn}>
      <FilmScreenSkeleton visitor={!owner} />
    </OpenShell>
  )
}

function FilmNotFound() {
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} signIn={signIn}>
      <UnknownFilm />
    </OpenShell>
  )
}

function FilmRoute() {
  const { page, friends, providers, social, alert, origin } =
    Route.useLoaderData()
  const { feito, erro } = Route.useSearch()
  const { owner, path, signIn } = useFrame()
  return (
    <OpenShell owner={owner} path={path} alert={alert} signIn={signIn}>
      <FilmScreen
        page={page}
        friends={friends}
        providers={providers}
        social={social}
        notice={feito}
        refusal={erro}
        address={`${origin}${path}`}
        visitor={!owner}
      />
    </OpenShell>
  )
}
