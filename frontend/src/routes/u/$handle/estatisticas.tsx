import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/profile'
import { readPublicStatsPage } from '#/content/public-stats'
import { kindSearch, searchKind, searchYear } from '#/content/stats'
import { PublicStatsScreen } from '#/ui/public-stats'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { pendingShape } from '#/ui/page-skeleton'

// Her Estatísticas on her Perfil (#627, map #586), open to anyone where
// the Perfil is: a closed one, a Pessoa without her own Conta and an
// unknown handle are the 404. `?ano=2025` is a year's tab. Never indexed,
// like the Perfil.
export const Route = createFileRoute('/u/$handle/estatisticas')({
  validateSearch: (search) => ({
    ano: searchYear(search.ano) ?? undefined,
    tipo: kindSearch(search.tipo),
  }),
  loaderDeps: ({ search }) => ({ year: search.ano ?? null }),
  loader: async ({ params, deps }) => {
    const page = await readPublicStatsPage({
      data: { handle: params.handle, year: deps.year },
    })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: PublicStatsNotFound,
  component: PublicStatsRoute,
  pendingComponent: pendingShape('stats'),
})

function PublicStatsNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function PublicStatsRoute() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const { page } = Route.useLoaderData()
  const kind = searchKind(Route.useSearch().tipo)
  return (
    <PublicShell owner={owner} handle={handle}>
      <PublicStatsScreen handle={handle} page={page} kind={kind} />
    </PublicShell>
  )
}
