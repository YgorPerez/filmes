import { createFileRoute, notFound } from '@tanstack/react-router'
import { readGroupYearInReviewPage } from '#/content/group-year-in-review'
import { pathYear } from '#/content/year-in-review'
import { GroupYearInReviewScreen } from '#/ui/group-year-in-review'
import { NotFound } from '#/ui/lost'
import { pendingShape } from '#/ui/page-skeleton'

// A Casa's Retrospectiva of a year (#625), from the Casa's page. A Casa
// the Dono is not in is the 404; a year not offered yet says when it opens
// (#927).
export const Route = createFileRoute('/_owner/casas/$casa/retrospectiva/$ano')({
  loader: async ({ params }) => {
    const year = pathYear(params.ano)
    if (year === null) throw notFound()
    const page = await readGroupYearInReviewPage({
      data: { household: params.casa, year },
    })
    if (page === 'unknown') throw notFound()
    return { page, year }
  },
  notFoundComponent: () => <NotFound what="household" />,
  component: HouseholdYearInReviewRoute,
  pendingComponent: pendingShape('stats'),
})

function HouseholdYearInReviewRoute() {
  const { casa } = Route.useParams()
  const { page, year } = Route.useLoaderData()
  return (
    <GroupYearInReviewScreen
      target={{ household: casa }}
      year={year}
      page={page}
    />
  )
}
