import { createFileRoute } from '@tanstack/react-router'
import { readImportsPage } from '#/content/imports'
import { moved } from '#/content/moved'
import { exportPath } from '#/content/paths'
import { doneOf, importsSearch } from '#/content/imports-search'
import { PersonExportScreen } from '#/ui/import-export'

// A Pessoa's Levar daqui (#1421), under her page. The Dono's own is under
// Meu gosto.
export const Route = createFileRoute('/_owner/pessoas/$pessoa/levar')({
  validateSearch: importsSearch,
  beforeLoad: ({ params, context, location }) => {
    if (params.pessoa === context.owner.person)
      moved(exportPath(params.pessoa, true), location.searchStr)
  },
  loader: ({ params }) => readImportsPage({ data: params.pessoa }),
  component: PersonExportRoute,
})

function PersonExportRoute() {
  const { pessoa } = Route.useParams()
  const search = Route.useSearch()
  return (
    <PersonExportScreen
      slug={pessoa}
      page={Route.useLoaderData()}
      done={doneOf(search)}
      refusal={search.erro}
    />
  )
}
