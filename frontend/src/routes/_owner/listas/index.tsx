import { createFileRoute } from '@tanstack/react-router'
import { listDone, listRefusal } from '#/content/list-form'
import { readMyLists } from '#/content/lists'
import { MyListsScreen } from '#/ui/film-lists'
import { pendingShape } from '#/ui/page-skeleton'

// Her Listas (#596, map #459) and "Nova lista".
export const Route = createFileRoute('/_owner/listas/')({
  validateSearch: (search: Record<string, unknown>) => ({
    feito: listDone(search.feito),
    erro: listRefusal(search.erro),
  }),
  loader: () => readMyLists(),
  component: MyListsRoute,
  pendingComponent: pendingShape('list'),
})

function MyListsRoute() {
  const { feito, erro } = Route.useSearch()
  return (
    <MyListsScreen lists={Route.useLoaderData()} done={feito} refusal={erro} />
  )
}
