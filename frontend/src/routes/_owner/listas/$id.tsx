import { createFileRoute, notFound } from '@tanstack/react-router'
import { listDone, listRefusal } from '#/content/session-request'
import { readListEditor } from '#/content/lists'
import { FilmListEditor } from '#/ui/film-list'
import { LIST_EDITOR } from '#/ui/film-declared'
import { useLeaveSheet } from '#/ui/my-data'
import { pendingShape } from '#/ui/page-pending'

// Her Lista's editor (#596, map #459). Someone else's Lista, or one that
// does not exist, is the 404 inside the shell.
export const Route = createFileRoute('/_owner/listas/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    feito: listDone(search.feito),
    erro: listRefusal(search.erro),
  }),
  loader: async ({ params }) => {
    const editor = await readListEditor({ data: { id: params.id } })
    if (editor === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (editor === null) throw new Error('lists unavailable')
    return editor
  },
  component: ListEditorRoute,
  pendingComponent: pendingShape('list'),
})

function ListEditorRoute() {
  const { feito, erro } = Route.useSearch()
  const { list, covers, fractions } = Route.useLoaderData()
  // An app link away with changes not saved asks first (#968), in the
  // room's sheet (#1044).
  const { onUnsaved, sheet } = useLeaveSheet(LIST_EDITOR.leave)
  return (
    <>
      <FilmListEditor
        actor={Route.useRouteContext().owner.name}
        list={list}
        covers={covers}
        fractions={fractions}
        done={feito}
        refusal={erro}
        onUnsaved={onUnsaved}
      />
      {sheet}
    </>
  )
}
