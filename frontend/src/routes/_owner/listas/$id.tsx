import { createFileRoute, notFound } from '@tanstack/react-router'
import { searchFor, searchParam } from '#/content/catalog-search'
import { listDone, listRefusal } from '#/content/list-form'
import { readListEditor } from '#/content/lists'
import { FilmListEditor } from '#/ui/film-list-editor'
import { LIST_EDITOR } from '#/ui/film-list.copy'
import { useLeaveSheet } from '#/ui/leave-sheet'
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
    const [editor, search] = await Promise.all([
      readListEditor({ data: { id: params.id } }),
      searchFor(deps.buscar, 'films'),
    ])
    if (editor === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (editor === null) throw new Error('lists unavailable')
    return { ...editor, search }
  },
  component: ListEditorRoute,
  pendingComponent: pendingShape('list'),
})

function ListEditorRoute() {
  const { feito, erro } = Route.useSearch()
  const { list, covers, search } = Route.useLoaderData()
  // An app link away with changes not saved asks first (#968), in the
  // room's sheet (#1044).
  const { onUnsaved, sheet } = useLeaveSheet(LIST_EDITOR.leave)
  return (
    <>
      <FilmListEditor
        list={list}
        covers={covers}
        search={search}
        done={feito}
        refusal={erro}
        onUnsaved={onUnsaved}
      />
      {sheet}
    </>
  )
}
