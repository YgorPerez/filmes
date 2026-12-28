import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { useCallback } from 'react'
import {
  TITLE_HEADERS,
  readNameBiography,
  readNamePage,
} from '#/content/film-page'
import { loadNameCovers } from '#/content/name-covers'
import { nameGridSearch } from '@filmes/finder/name-search'
import { signInPath } from '#/content/paths'
import { NameScreen, UnknownName } from '#/ui/name-screen'
import { pendingShape } from '#/ui/page-pending'
import { namePreviewMeta } from '#/ui/name-preview'
import { noindexPreviewHead } from '#/ui/route-head'
import { OpenShell } from '#/ui/shell'

// A director's, actor's or writer's page (#474), by the Wikidata id. An id
// out of the Catálogo is a 404. TMDB's id of someone (#3819) opens the page too, and once the Catálogo has her it goes to
// hers. Outside `_owner` (#1633), as the film's
// page (#1175): a guest of the Link da Sessão who taps a name in a film's
// sheet reads the Catálogo's part in the outside shell, with no Dono data
// and no Dono action; a Dono reads it in the app shell, as before. Never
// indexed (`noindex`, in the head and the header).
export const Route = createFileRoute('/nome/$id')({
  validateSearch: nameGridSearch,
  loader: async ({ params, location, context: { origin } }) => {
    const read = await readNamePage({ data: params.id })
    if (read === 'unknown') throw notFound()
    if (read.page && read.page.id !== params.id)
      throw redirect({
        href: `/nome/${read.page.id}${location.searchStr}`,
        replace: true,
      })
    // Its link preview (#1996): only the Catálogo's part and TMDB's.
    const meta = read.preview ? namePreviewMeta(origin, read.preview) : []
    return { ...read, meta }
  },
  head: noindexPreviewHead,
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

const Pending = pendingShape('grid')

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
  const { id } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const loadCovers = useCallback(
    (films: readonly string[]) => loadNameCovers(id, films),
    [id],
  )
  return (
    <OpenShell {...frame}>
      <NameScreen
        page={page}
        covers={covers}
        loadCovers={loadCovers}
        loadBiography={() => readNameBiography({ data: id })}
        search={search}
        onSearch={(next) =>
          void navigate({ search: next, replace: true, resetScroll: false })
        }
        visitor={!frame.owner}
      />
    </OpenShell>
  )
}
