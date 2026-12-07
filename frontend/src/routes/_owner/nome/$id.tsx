import { createFileRoute, notFound } from '@tanstack/react-router'
import { readNamePage } from '#/content/name-page'
import { NameScreen, UnknownName } from '#/ui/name-page'
import { pendingShape } from '#/ui/page-skeleton'

// A director's, actor's or writer's page (#474), by the Wikidata id. An id
// out of the Catálogo is a 404.
export const Route = createFileRoute('/_owner/nome/$id')({
  loader: async ({ params }) => {
    const page = await readNamePage({ data: params.id })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  notFoundComponent: UnknownName,
  component: NameRoute,
  pendingComponent: pendingShape('list'),
})

function NameRoute() {
  const { page } = Route.useLoaderData()
  return <NameScreen page={page} />
}
