import { createFileRoute, notFound } from '@tanstack/react-router'
import { searchFor, searchParam } from '#/content/catalog-search'
import { listDone, listRefusal } from '#/content/list-form'
import { readListEditor } from '#/content/lists'
import { FilmListEditor } from '#/ui/film-list-editor'
import { LIST_EDITOR } from '#/ui/film-list.copy'
import { useLeaveQuestion } from '#/ui/kit/leave-guard'
import { pendingShape } from '#/ui/page-skeleton'

// Her Lista's editor (#596, map #459). Someone else's Lista, or one that
// does not exist, is the 404 inside the shell.
export const Route = createFileRoute('/_owner/listas/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    feito: listDone(search.feito),
    erro: listRefusal(search.erro),
    buscar: searchParam(search.buscar),
  }),
  loaderDeps: ({ search }) => ({ buscar: search.buscar }),
  loader: async ({ params, deps }) => {
    const [list, search] = await Promise.all([
      readListEditor({ data: { id: params.id } }),
      searchFor(deps.buscar, 'films'),
    ])
    if (list === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (list === null) throw new Error('lists unavailable')
    return { list, search }
  },
  component: ListEditorRoute,
  pendingComponent: pendingShape('list'),
})

function ListEditorRoute() {
  const { feito, erro } = Route.useSearch()
  const { list, search } = Route.useLoaderData()
  // An app link away with changes not saved asks first (#968).
  const onUnsaved = useLeaveQuestion(LIST_EDITOR.leave)
  return (
    <FilmListEditor
      list={list}
      search={search}
      done={feito}
      refusal={erro}
      onUnsaved={onUnsaved}
    />
  )
}
