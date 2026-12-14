import { createFileRoute } from '@tanstack/react-router'
import { searchFor } from '#/content/catalog-search'
import { readQueue } from '#/content/people'
import { queueSearch } from '#/content/catalog-search'
import { QueueScreen } from '#/ui/film-list'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/meu-gosto/fila')({
  validateSearch: queueSearch,
  loaderDeps: ({ search }) => ({ buscar: search.buscar, para: search.para }),
  loader: async ({ deps }) => {
    const [queue, search] = await Promise.all([
      readQueue(),
      deps.para === undefined ? null : searchFor(deps.buscar, 'films'),
    ])
    return { queue, search }
  },
  component: QueueRoute,
  pendingComponent: pendingShape('list'),
})

function QueueRoute() {
  const { feito, erro, resolvidos, restam, item, titulo, para, de } =
    Route.useSearch()
  const { queue, search } = Route.useLoaderData()
  const { owner } = Route.useRouteContext()
  return (
    <QueueScreen
      viewer={owner.person}
      queue={queue}
      done={
        feito && {
          notice: feito,
          resolved: resolvidos,
          left: restam,
          item,
          title: titulo,
        }
      }
      refusal={erro}
      search={para && search ? { item: para, answer: search } : undefined}
      from={de}
    />
  )
}
