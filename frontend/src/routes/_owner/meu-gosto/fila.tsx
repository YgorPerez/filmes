import { createFileRoute } from '@tanstack/react-router'
import { readQueue } from '#/content/people'
import { queueSearch } from '#/content/catalog-search'
import { QueueScreen } from '#/ui/film-list'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/meu-gosto/fila')({
  validateSearch: queueSearch,
  loader: () => readQueue(),
  component: QueueRoute,
  pendingComponent: pendingShape('list'),
})

function QueueRoute() {
  const { feito, erro, resolvidos, restam, item, titulo, de } =
    Route.useSearch()
  const queue = Route.useLoaderData()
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
      from={de}
    />
  )
}
