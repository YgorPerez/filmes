import { createFileRoute, notFound } from '@tanstack/react-router'
import { TITLE_HEADERS, readNamePage } from '#/content/film-page'
import { signInPath } from '#/content/paths'
import { NameScreen, UnknownName } from '#/ui/film-view'
import { pendingShape } from '#/ui/page-pending'
import { linkPreview } from '#/ui/link-preview'
import { namePreview } from '#/ui/name-preview'
import { OpenShell } from '#/ui/shell'

// A director's, actor's or writer's page (#474), by the Wikidata id. An id
// out of the Catálogo is a 404. Outside `_owner` (#1633), as the film's
// page (#1175): a guest of the Link da Sessão who taps a name in a film's
// sheet reads the Catálogo's part in the outside shell, with no Dono data
// and no Dono action; a Dono reads it in the app shell, as before. Never
// indexed (`noindex`, in the head and the header).
export const Route = createFileRoute('/nome/$id')({
  loader: async ({ params }) => {
    const read = await readNamePage({ data: params.id })
    if (read === 'unknown') throw notFound()
    return read
  },
  head: ({ match, loaderData }) => {
    const page = loaderData?.page
    // The link preview (#1996): only the Catálogo's part and TMDB's.
    const preview = page
      ? {
          ...namePreview(page, loaderData.covers),
          path: `/nome/${encodeURIComponent(page.id)}`,
        }
      : null
    return {
      meta: [
        { name: 'robots', content: 'noindex' },
        ...(preview === null
          ? []
          : linkPreview({
              origin: match.context.origin,
              ...preview,
            })),
      ],
    }
  },
  headers: () => TITLE_HEADERS,
  notFoundComponent: NameNotFound,
  component: NameRoute,
  pendingComponent: NamePending,
})

/** The page's frame for whoever looks, at the name's own path. */
function useFrame() {
  const { owner } = Route.useRouteContext()
  const path = `/nome/${encodeURIComponent(Route.useParams().id)}`
  return { owner, path, signIn: signInPath(path) }
}

const Pending = pendingShape('list')

function NamePending() {
  return (
    <OpenShell {...useFrame()}>
      <Pending />
    </OpenShell>
  )
}

function NameNotFound() {
  return (
    <OpenShell {...useFrame()}>
      <UnknownName />
    </OpenShell>
  )
}

function NameRoute() {
  const { page, covers } = Route.useLoaderData()
  const frame = useFrame()
  return (
    <OpenShell {...frame}>
      <NameScreen page={page} covers={covers} visitor={!frame.owner} />
    </OpenShell>
  )
}
