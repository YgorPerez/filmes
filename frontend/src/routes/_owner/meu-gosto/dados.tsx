import { withOwnSignIn } from '#/content/own-sign-in'
import { createFileRoute } from '@tanstack/react-router'
import { MyTastePage } from '#/ui/my-taste-page'
import { loadMyTaste } from '#/ui/my-taste-queries'
import { myTasteSearch } from '#/content/owner'
import { pendingShape } from '#/ui/page-pending'

// Dados e apps (#1419): the connector and the setup guide's leftovers
// and her package, a page of its own reached from Você's Dados.
// It was a tab of Meu gosto (`?aba=dados`), which redirects here.
export const Route = createFileRoute('/_owner/meu-gosto/dados')({
  validateSearch: myTasteSearch,
  loaderDeps: ({ search }) => ({ restaurar: search.restaurar }),
  loader: ({ context, deps, cause }) =>
    withOwnSignIn(context.owner, () =>
      loadMyTaste({
        queryClient: context.queryClient,
        person: context.owner.person,
        part: 'dados',
        restaurar: deps.restaurar,
        switching: cause === 'stay',
      }),
    ),
  component: MyDataRoute,
  pendingComponent: pendingShape('person'),
})

function MyDataRoute() {
  const { owner } = Route.useRouteContext()
  return (
    <MyTastePage
      person={owner.person}
      part="dados"
      search={Route.useSearch()}
      data={Route.useLoaderData()}
    />
  )
}
