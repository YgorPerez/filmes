import { createFileRoute } from '@tanstack/react-router'
import { readAccountDeletion } from '#/content/account-deletion'
import {
  ACCOUNT_DELETION_POST,
  isAccountDeletionError,
} from '#/content/account-deletion-form'
import { AccountDeletionScreen } from '#/ui/account-deletion'

// "Excluir minha conta" (#606): what goes, what stays for a while, and her
// handle typed to confirm.
export const Route = createFileRoute('/_owner/meu-gosto/excluir-conta')({
  validateSearch: (search) => ({
    erro: isAccountDeletionError(search.erro) ? search.erro : undefined,
  }),
  loader: () => readAccountDeletion(),
  component: AccountDeletionRoute,
})

function AccountDeletionRoute() {
  const deletion = Route.useLoaderData()
  const { erro } = Route.useSearch()
  return (
    <AccountDeletionScreen
      deletion={deletion}
      action={ACCOUNT_DELETION_POST}
      error={erro}
    />
  )
}
