import { createFileRoute, notFound } from '@tanstack/react-router'
import { readStatsPage } from '#/content/stats'
import { kindSearch, searchKind, searchYear } from '#/content/stats-search'
import { UnknownPerson } from '#/ui/people'
import { StatsScreen } from '#/ui/stats'
import { pendingShape } from '#/ui/page-pending'

// A Pessoa's Estatísticas (#620): the Dono's own too, from Meu gosto. No
// Pessoa with the slug is a 404. `?ano=2025` is a year's tab (#621); an
// address without a year, or with something else, is all time.
export const Route = createFileRoute('/_owner/pessoas/$pessoa/estatisticas')({
  validateSearch: (search) => ({
    ano: searchYear(search.ano) ?? undefined,
    tipo: kindSearch(search.tipo),
  }),
  loaderDeps: ({ search }) => ({
    year: search.ano ?? null,
    kind: searchKind(search.tipo),
  }),
  loader: async ({ params, deps }) => {
    const page = await readStatsPage({
      data: {
        person: params.pessoa,
        year: deps.year,
        kind: deps.kind,
        whole: import.meta.env.SSR,
      },
    })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  notFoundComponent: UnknownPerson,
  component: StatsRoute,
  pendingComponent: pendingShape('stats'),
})

function StatsRoute() {
  const { pessoa } = Route.useParams()
  const { owner } = Route.useRouteContext()
  const { page } = Route.useLoaderData()
  const { ano, tipo } = Route.useSearch()
  const kind = searchKind(tipo)
  return (
    <StatsScreen
      slug={pessoa}
      own={pessoa === owner.person}
      page={page}
      year={ano ?? null}
      kind={kind}
    />
  )
}
