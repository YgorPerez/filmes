import { createFileRoute, notFound } from '@tanstack/react-router'
import { householdCollectionSearch } from '#/content/household-collection'
import { readHouseholdCollection } from '#/content/household-collection-read'
import { householdDefaultsSearch } from '#/content/household-defaults'
import { readDefaultsChoices } from '#/content/household-defaults-read'
import { householdSearch } from '#/content/household-form'
import { readHouseholdPage } from '#/content/households'
import { HouseholdScreen } from '#/ui/household'
import { NotFound } from '#/ui/lost'

// A Casa's page (#487). One the Dono is not in is the 404, the same as one
// that does not exist (#485).
export const Route = createFileRoute('/_owner/casas/$casa/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...householdSearch(search),
    ...householdDefaultsSearch(search),
    ...householdCollectionSearch(search),
  }),
  loader: async ({ params }) => {
    const [household, choices, collection] = await Promise.all([
      readHouseholdPage({ data: params.casa }),
      readDefaultsChoices(),
      readHouseholdCollection({ data: params.casa }),
    ])
    if (household === 'unknown') throw notFound()
    return { household, choices, collection }
  },
  notFoundComponent: () => <NotFound what="household" />,
  component: HouseholdRoute,
})

function HouseholdRoute() {
  const {
    feito,
    erro,
    padroes,
    'padroes-erro': defaultsRefusal,
    colecao,
    'colecao-erro': collectionRefusal,
  } = Route.useSearch()
  const { owner } = Route.useRouteContext()
  const { household, choices, collection } = Route.useLoaderData()
  return (
    <HouseholdScreen
      household={household}
      self={owner.person}
      notice={feito}
      refusal={erro}
      defaults={{
        choices,
        saved: padroes === 'salvos',
        refusal: defaultsRefusal,
      }}
      collection={{
        films: collection,
        notice: colecao,
        refusal: collectionRefusal,
      }}
    />
  )
}
