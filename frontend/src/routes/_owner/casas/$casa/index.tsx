import { createFileRoute, notFound } from '@tanstack/react-router'
import { householdSearch } from '#/content/household-form'
import { readHouseholdPage } from '#/content/households'
import { HouseholdScreen } from '#/ui/household'
import { NotFound } from '#/ui/lost'

// A Casa's page (#487). One the Dono is not in is the 404, the same as one
// that does not exist (#485).
export const Route = createFileRoute('/_owner/casas/$casa/')({
  validateSearch: householdSearch,
  loader: async ({ params }) => {
    const household = await readHouseholdPage({ data: params.casa })
    if (household === 'unknown') throw notFound()
    return { household }
  },
  notFoundComponent: () => <NotFound what="household" />,
  component: HouseholdRoute,
})

function HouseholdRoute() {
  const { feito, erro } = Route.useSearch()
  const { owner } = Route.useRouteContext()
  return (
    <HouseholdScreen
      household={Route.useLoaderData().household}
      self={owner.person}
      notice={feito}
      refusal={erro}
    />
  )
}
