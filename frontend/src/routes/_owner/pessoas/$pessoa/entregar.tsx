import { ownSignInOnly } from '#/content/own-sign-in'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { claimKeeperSearch } from '#/content/paths'
import { readClaimKeeperPage } from '#/content/household-collection'
import { ClaimKeeper } from '#/ui/login'
import { UnknownPerson } from '#/ui/people'

// A Pessoa's Link de reivindicação (#521), under her page: the keeper hands
// her over to her own Google account.
export const Route = createFileRoute('/_owner/pessoas/$pessoa/entregar')({
  validateSearch: claimKeeperSearch,
  loaderDeps: ({ search }) => ({ chave: search.chave }),
  loader: async ({ context, params, deps }) => {
    await ownSignInOnly(context.owner)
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
