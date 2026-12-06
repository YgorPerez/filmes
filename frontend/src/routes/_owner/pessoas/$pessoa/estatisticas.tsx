import { createFileRoute, notFound } from '@tanstack/react-router'
import { readStatsPage } from '#/content/stats'
import { UnknownPerson } from '#/ui/person'
import { StatsScreen } from '#/ui/stats'

// A Pessoa's Estatísticas (#620): the Dono's own too, from Meu gosto. No
// Pessoa with the slug is a 404.
export const Route = createFileRoute('/_owner/pessoas/$pessoa/estatisticas')({
  loader: async ({ params }) => {
    const page = await readStatsPage({ data: params.pessoa })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  notFoundComponent: UnknownPerson,
  component: StatsRoute,
})

function StatsRoute() {
  const { pessoa } = Route.useParams()
  const { owner } = Route.useRouteContext()
  const { page } = Route.useLoaderData()
  return <StatsScreen slug={pessoa} own={pessoa === owner.person} page={page} />
}
