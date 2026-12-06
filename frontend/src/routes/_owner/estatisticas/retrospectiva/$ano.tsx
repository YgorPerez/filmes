import { createFileRoute, notFound } from '@tanstack/react-router'
import { groupSlugs } from '#/content/group-stats'
import { readGroupYearInReviewPage } from '#/content/group-year-in-review'
import { pathYear } from '#/content/year-in-review'
import { GroupYearInReviewScreen } from '#/ui/group-year-in-review'
import { UnknownPerson } from '#/ui/person'

// A group's Retrospectiva of a year (#625), at
// `/estatisticas/retrospectiva/<ano>?p=a,b`, from the group's
// Estatísticas. No slug, a name of no one, a group the Dono is not in or a
// year not offered yet is the 404.
export const Route = createFileRoute('/_owner/estatisticas/retrospectiva/$ano')(
  {
    validateSearch: (search) => ({ p: groupSlugs(search.p).join(',') }),
    loaderDeps: ({ search }) => ({ people: groupSlugs(search.p) }),
    loader: async ({ params, deps }) => {
      const year = pathYear(params.ano)
      if (year === null || deps.people.length === 0) throw notFound()
      const page = await readGroupYearInReviewPage({
        data: { people: deps.people, year },
      })
      if (page === 'unknown') throw notFound()
      return { page, year, slugs: deps.people }
    },
    notFoundComponent: UnknownPerson,
    component: GroupYearInReviewRoute,
  },
)

function GroupYearInReviewRoute() {
  const { page, year, slugs } = Route.useLoaderData()
  return (
    <GroupYearInReviewScreen
      target={{ people: slugs }}
      year={year}
      page={page}
    />
  )
}
