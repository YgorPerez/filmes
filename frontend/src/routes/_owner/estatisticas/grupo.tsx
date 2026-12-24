import { createFileRoute, notFound } from '@tanstack/react-router'
import { readGroupStatsPage } from '#/content/stats'
import { searchYear, groupSlugs } from '#/content/stats-search'
import { UnknownPerson } from '#/ui/people'
import { GroupStatsScreen } from '#/ui/stats-group'
import { pendingShape } from '#/ui/page-pending'

// A group's Estatísticas (#623), at `/estatisticas/grupo?p=a,b`: from a
// Session's ⋯ menu ("Estatísticas deste grupo") and from the Sessões tab.
// No slug, or a name of no one, is a 404.
export const Route = createFileRoute('/_owner/estatisticas/grupo')({
  validateSearch: (search) => ({
    ano: searchYear(search.ano) ?? undefined,
    p: groupSlugs(search.p).join(','),
  }),
  loaderDeps: ({ search }) => ({
    year: search.ano ?? null,
    people: groupSlugs(search.p),
  }),
  loader: async ({ deps }) => {
    if (deps.people.length === 0) throw notFound()
    const page = await readGroupStatsPage({ data: deps })
    if (page === 'unknown') throw notFound()
    return { year: deps.year, page, slugs: deps.people }
  },
  notFoundComponent: UnknownPerson,
  component: GroupStatsRoute,
  pendingComponent: pendingShape('stats'),
})

function GroupStatsRoute() {
  const { year, page, slugs } = Route.useLoaderData()
  const { owner } = Route.useRouteContext()
  return (
    <GroupStatsScreen
      year={year}
      slugs={slugs}
      page={page}
      viewer={owner.person}
    />
  )
}
