import { createFileRoute, notFound } from '@tanstack/react-router'
import { claimKeeperSearch } from '#/content/claim-link-address'
import { readClaimKeeperPage } from '#/content/claim-link'
import { ClaimKeeper } from '#/ui/claim-link'
import { UnknownPerson } from '#/ui/person'

// A Pessoa's Link de reivindicação (#521), under her page: the keeper hands
// her over to her own Google account.
export const Route = createFileRoute('/_owner/pessoas/$pessoa/entregar')({
  validateSearch: claimKeeperSearch,
  loaderDeps: ({ search }) => ({ chave: search.chave }),
  loader: async ({ params, deps }) => {
    const page = await readClaimKeeperPage({
      data: { person: params.pessoa, chave: deps.chave },
    })
    if (page === 'unknown') throw notFound()
    return { page }
  },
  notFoundComponent: UnknownPerson,
  component: ClaimKeeperRoute,
})

function ClaimKeeperRoute() {
  const { pessoa } = Route.useParams()
  const { feito, erro } = Route.useSearch()
  const { page } = Route.useLoaderData()
  return <ClaimKeeper slug={pessoa} page={page} notice={feito} refusal={erro} />
}
