import { createFileRoute, notFound } from '@tanstack/react-router'
import { householdDefaultsSearch } from '#/content/household-defaults'
import { readDefaultsChoices } from '#/content/household-defaults-read'
import { householdSearch } from '#/content/household-form'
import {
  householdListSearch,
  readHouseholdListSection,
} from '#/content/household-list'
import { readHouseholdPage } from '#/content/households'
import { HouseholdScreen } from '#/ui/household'
import { NotFound } from '#/ui/lost'

// A Casa's page (#487). One the Dono is not in is the 404, the same as one
// that does not exist (#485).
export const Route = createFileRoute('/_owner/casas/$casa/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...householdSearch(search),
    ...householdDefaultsSearch(search),
    ...householdListSearch(search),
  }),
  loaderDeps: ({ search }) => ({ buscar: search.buscar }),
  loader: async ({ params, deps }) => {
    // The Lista da Casa (#502) beside the Casa: null for a Casa she is
    // not in, which is the 404 anyway.
    const [household, choices, list] = await Promise.all([
      readHouseholdPage({ data: params.casa }),
      readDefaultsChoices(),
      readHouseholdListSection({
        data: { household: params.casa, query: deps.buscar },
      }),
    ])
    if (household === 'unknown') throw notFound()
    return { household, choices, list }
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
    lista,
    buscar,
  } = Route.useSearch()
  const { owner } = Route.useRouteContext()
  const { household, choices, list } = Route.useLoaderData()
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
      list={{ section: list, query: buscar ?? '', notice: lista }}
    />
  )
}
