import { createFileRoute } from '@tanstack/react-router'
import { readImportsPage } from '#/content/imports'
import { doneOf, importsSearch } from '#/content/imports-search'
import { PersonExportScreen } from '#/ui/import-export'

// The Dono's own Levar daqui (#1421), under Meu gosto.
export const Route = createFileRoute('/_owner/meu-gosto/levar')({
  validateSearch: importsSearch,
  loader: ({ context }) => readImportsPage({ data: context.owner.person }),
  component: MyExportRoute,
})

function MyExportRoute() {
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
  return (
    <PersonExportScreen
      slug={owner.person}
      page={Route.useLoaderData()}
      done={doneOf(search)}
      refusal={search.erro}
    />
  )
}
