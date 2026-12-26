import { ownSignInOnly } from '#/content/own-sign-in'
import { createFileRoute } from '@tanstack/react-router'
import { MyTastePage } from '#/ui/my-taste-page'
import { loadMyTaste } from '#/ui/my-taste-queries'
import { myTasteSearch } from '#/content/owner'
import { pendingShape } from '#/ui/page-pending'

// Conta (#1419): her name, her Perfil, her browsers' Avisos, who keeps
// her, whom she blocks and Excluir minha conta, a page of its own reached
// from Você's Conta and Avisos. It was a tab of Meu gosto (`?aba=conta`),
// which redirects here.
export const Route = createFileRoute('/_owner/meu-gosto/conta')({
  validateSearch: myTasteSearch,
  loader: async ({ context, cause }) => {
    await ownSignInOnly(context.owner)
    return loadMyTaste({
      queryClient: context.queryClient,
      person: context.owner.person,
      part: 'conta',
      switching: cause === 'stay',
    })
  },
  component: AccountRoute,
  pendingComponent: pendingShape('person'),
})

function AccountRoute() {
  const { owner } = Route.useRouteContext()
  return (
    <MyTastePage
      person={owner.person}
      part="conta"
      search={Route.useSearch()}
      data={Route.useLoaderData()}
    />
  )
}
