import { createFileRoute, notFound } from '@tanstack/react-router'
import { searchFor, searchParam } from '#/content/catalog-search'
import { listDone, listRefusal } from '#/content/list-form'
import { readListEditor } from '#/content/lists'
import { FilmListEditor } from '#/ui/film-list-editor'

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
})

function ListEditorRoute() {
  const { feito, erro } = Route.useSearch()
  const { list, search } = Route.useLoaderData()
  return (
    <FilmListEditor list={list} search={search} done={feito} refusal={erro} />
  )
}
