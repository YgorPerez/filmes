import { readFailed } from '@filmes/finder/failure-report'
import { useQuery } from '@tanstack/react-query'
import { readFilmCinemaMatches } from '#/content/cinema-matches'
import { lazy, Suspense } from 'react'
import { openPageHeaders } from '#/content/open-page'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { filmSearch } from '#/content/film-search'
import {
  readTitleBundle,
  readTitleFrame,
  TITLE_HEADERS,
} from '#/content/film-page'
import { useTitleHash } from '#/ui/title-tabs'
import { Button } from '#/ui/ds/button'
import { CINEMA_ANCHOR, signInPath, titlePath } from '#/content/paths'
import { FilmScreen, FilmScreenSkeleton, UnknownFilm } from '#/ui/film-screen'
import { OpenShell } from '#/ui/shell'
import { linkPreview } from '#/ui/link-preview'
import { UntilOpen } from '#/ui/lost-page'
import { noindexPreviewHead } from '#/ui/route-head'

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
    const [{ page, view, preview }, [alert, origin]] = await Promise.all([
      readTitleBundle({ data: { id: params.id, includeFriends: true } }),
      readTitleFrame(owner, queryClient),
    ])
    if (page === 'unknown') throw notFound()
    if (page?.kind === 'show')
      throw redirect({ href: titlePath(page.id, 'show'), statusCode: 301 })
    return {
      page,
      view,
      alert,
      origin,
      meta: preview
        ? linkPreview({
            origin,
            path: titlePath(params.id, 'film'),
            ...preview,
          })
        : [],
    }
  },
  // Its link preview (#1995), built in the loader.
  head: noindexPreviewHead,
  headers: ({ match }) => ({
    ...TITLE_HEADERS,
    ...openPageHeaders(match.context.owner),
  }),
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
      <UntilOpen>
        <FilmScreenSkeleton visitor={!owner} />
      </UntilOpen>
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

const FilmCinema = lazy(() => import('#/ui/film-cinema'))

function useFilmListings(film: string | undefined) {
  const direct = useTitleHash() === CINEMA_ANCHOR
  const listings = useQuery({
    queryKey: ['film-cinema-matches'],
    queryFn: () => readFilmCinemaMatches().catch(readFailed),
    enabled: film !== undefined,
    staleTime: 60_000,
    retry: false,
  })
  const listed = film !== undefined && !!listings.data?.[film]
  const loading = listings.isEnabled && listings.isFetching
  const pending = direct && listings.isEnabled && !listed
  return {
    listed,
    loading,
    fallback: pending ? (
      <div role="status" className="grid justify-items-start gap-3">
        {loading ? (
          'Consultando horários…'
        ) : (
          <>
            <p>Não foi possível confirmar sessões para este filme.</p>
            <Button variant="secondary" onClick={() => void listings.refetch()}>
              Consultar novamente
            </Button>
          </>
        )}
      </div>
    ) : undefined,
  }
}

function FilmRoute() {
  const { page, view, alert, origin } = Route.useLoaderData()
  const { feito, erro, ate } = Route.useSearch()
  const { owner, path, signIn } = useFrame()
  const listings = useFilmListings(
    !owner?.borrowed && page?.kind === 'film' ? page.id : undefined,
  )
  return (
    <OpenShell owner={owner} path={path} alert={alert} signIn={signIn}>
      <FilmScreen
        page={page}
        cinema={
          page && listings.listed ? (
            owner ? (
              <Suspense fallback={<p role="status">Carregando horários…</p>}>
                <FilmCinema owner={owner.person} film={page.id} />
              </Suspense>
            ) : (
              'sign-in'
            )
          ) : (
            listings.fallback
          )
        }
        loadingShowtimes={listings.loading}
        view={view}
        notice={feito}
        refusal={erro}
        undoUntil={ate}
        address={`${origin}${path}`}
        visitor={!owner}
      />
    </OpenShell>
  )
}
