import { createFileRoute } from '@tanstack/react-router'
import { claimSearch } from '#/content/claim-link-address'
import { readClaimPage } from '#/content/claim-link'
import { ClaimLanding } from '#/ui/claim-link'

// The page a Link de reivindicação opens (#521): the Pessoa's name and the
// Google sign-in that makes her the account's; or why the link no longer
// works. Public, outside the app shell.
export const Route = createFileRoute('/reivindicar')({
  validateSearch: claimSearch,
  loaderDeps: ({ search }) => ({ chave: search.chave }),
  loader: ({ deps }) => readClaimPage({ data: deps }),
  component: ClaimRoute,
})

function ClaimRoute() {
  const { chave, recusa } = Route.useSearch()
  return (
    <ClaimLanding
      chave={chave ?? null}
      link={Route.useLoaderData()}
      refusal={recusa}
    />
  )
}
