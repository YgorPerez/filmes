import { createFileRoute, notFound } from '@tanstack/react-router'
import { groupSlugs, readGroupStatsPage } from '#/content/group-stats'
import { UnknownPerson } from '#/ui/person'
import { GroupStatsScreen } from '#/ui/group-stats'
import { pendingShape } from '#/ui/page-pending'

// A group's Estatísticas (#623), at `/estatisticas/grupo?p=a,b`: from a
// Session's ⋯ menu ("Estatísticas deste grupo") and from the Sessões tab.
// No slug, or a name of no one, is a 404.
export const Route = createFileRoute('/_owner/estatisticas/grupo')({
  validateSearch: (search) => ({ p: groupSlugs(search.p).join(',') }),
  loaderDeps: ({ search }) => ({ people: groupSlugs(search.p) }),
  loader: async ({ deps }) => {
    if (deps.people.length === 0) throw notFound()
    const page = await readGroupStatsPage({ data: deps.people })
    if (page === 'unknown') throw notFound()
    return { page, slugs: deps.people }
  },
  notFoundComponent: UnknownPerson,
  component: GroupStatsRoute,
  pendingComponent: pendingShape('stats'),
})

function GroupStatsRoute() {
  const { page, slugs } = Route.useLoaderData()
  const { owner } = Route.useRouteContext()
  return <GroupStatsScreen slugs={slugs} page={page} viewer={owner.person} />
}
