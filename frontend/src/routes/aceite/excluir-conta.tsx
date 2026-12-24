import { createFileRoute, redirect } from '@tanstack/react-router'
import { readConsentAccountDeletion } from '#/content/people'
import {
  ACCOUNT_DELETION_PAGE,
  consentPath,
  isAccountDeletionError,
} from '#/content/paths'
import { AccountDeletionScreen } from '#/ui/my-data'

// "Excluir minha conta" (#606) for a Conta that has not given the sign-up
// step (#2534): deleting her data is her right, with or without the Termos
// (LGPD art. 18). The page of Meu gosto, outside the app shell; a Dono
// goes to that one.
const BACK = { href: consentPath(), label: 'Voltar' } as const

export const Route = createFileRoute('/aceite/excluir-conta')({
  validateSearch: (search) => ({
    erro: isAccountDeletionError(search.erro) ? search.erro : undefined,
  }),
  beforeLoad: ({ context }) => {
    if (context.owner) throw redirect({ href: ACCOUNT_DELETION_PAGE })
  },
  loader: async () => {
    const { deletion } = await readConsentAccountDeletion()
    if (deletion === undefined)
      throw redirect({
        to: '/entrar',
        search: { recusa: undefined, conta: undefined, voltar: undefined },
      })
    return deletion
  },
  component: ConsentAccountDeletionRoute,
})

function ConsentAccountDeletionRoute() {
  const { erro } = Route.useSearch()
  return (
    <AccountDeletionScreen
      deletion={Route.useLoaderData()}
      error={erro}
      back={BACK}
      cancel={BACK.href}
    />
  )
}
