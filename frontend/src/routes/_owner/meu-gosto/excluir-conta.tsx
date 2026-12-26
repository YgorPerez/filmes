import { ownSignInOnly } from '#/content/own-sign-in'
import { createFileRoute } from '@tanstack/react-router'
import { readAccountDeletion } from '#/content/people'
import { isAccountDeletionError } from '#/content/paths'
import { AccountDeletionScreen } from '#/ui/my-data'

// "Excluir minha conta" (#606): what goes, what stays for a while, and her
// handle typed to confirm.
export const Route = createFileRoute('/_owner/meu-gosto/excluir-conta')({
  validateSearch: (search) => ({
    erro: isAccountDeletionError(search.erro) ? search.erro : undefined,
  }),
  loader: async ({ context }) => {
    await ownSignInOnly(context.owner)
    return readAccountDeletion()
  },
  component: AccountDeletionRoute,
})

function AccountDeletionRoute() {
  const deletion = Route.useLoaderData()
  const { erro } = Route.useSearch()
  return <AccountDeletionScreen deletion={deletion} error={erro} />
}
