import { createFileRoute, notFound } from '@tanstack/react-router'
import { kindSearch, searchKind } from '#/content/stats'
import { pathYear, readYearInReviewPage } from '#/content/year-in-review'
import { UnknownPerson } from '#/ui/person'
import { YearInReviewScreen } from '#/ui/year-in-review'
import { pendingShape } from '#/ui/page-skeleton'

// A Pessoa's Retrospectiva of a year (#624), from her Estatísticas. No
// Pessoa with the slug is a 404; a year not offered yet says when it opens
// (#927).
export const Route = createFileRoute(
  '/_owner/pessoas/$pessoa/retrospectiva/$ano',
)({
  validateSearch: (search) => ({ tipo: kindSearch(search.tipo) }),
  loader: async ({ params }) => {
    const year = pathYear(params.ano)
    if (year === null) throw notFound()
    const page = await readYearInReviewPage({
      data: { person: params.pessoa, year },
    })
    if (page === 'unknown') throw notFound()
    return { page, year }
  },
  notFoundComponent: UnknownPerson,
  component: YearInReviewRoute,
  pendingComponent: pendingShape('stats'),
})

function YearInReviewRoute() {
  const { pessoa } = Route.useParams()
  const { owner } = Route.useRouteContext()
  const { page, year } = Route.useLoaderData()
  const kind = searchKind(Route.useSearch().tipo)
  return (
    <YearInReviewScreen
      slug={pessoa}
      own={pessoa === owner.person}
      year={year}
      page={page}
      kind={kind}
    />
  )
}
