import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS } from '#/content/owner'
import { readPublicStatsPage } from '#/content/stats'
import { kindSearch, searchKind, searchYear } from '#/content/stats-search'
import { PublicStatsScreen } from '#/ui/stats'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { pendingShape } from '#/ui/page-pending'
import { noindexHead } from '#/ui/route-head'

// Her Estatísticas on her Perfil (#627, map #586), open to anyone where
// the Perfil is: a closed one, a Pessoa without her own Conta and an
// unknown handle are the 404. `?ano=2025` is a year's tab. Never indexed,
// like the Perfil.
export const Route = createFileRoute('/u/$handle/estatisticas')({
  validateSearch: (search) => ({
    ano: searchYear(search.ano) ?? undefined,
    tipo: kindSearch(search.tipo),
  }),
  loaderDeps: ({ search }) => ({
    year: search.ano ?? null,
    kind: searchKind(search.tipo),
  }),
  loader: async ({ params, deps }) => {
    const page = await readPublicStatsPage({
      data: {
        handle: params.handle,
        year: deps.year,
        kind: deps.kind,
        whole: import.meta.env.SSR,
      },
    })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  head: noindexHead,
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
  const { ano, tipo } = Route.useSearch()
  const kind = searchKind(tipo)
  return (
    <PublicShell owner={owner} handle={handle}>
      <PublicStatsScreen
        handle={handle}
        page={page}
        year={ano ?? null}
        kind={kind}
      />
    </PublicShell>
  )
}
