import { createFileRoute } from '@tanstack/react-router'
import { withOwnSignIn } from '#/content/own-sign-in'
import { isHouseholdRefusal } from '#/content/session-request'
import { readNewHousehold } from '#/content/household-collection'
import { NewHousehold } from '#/ui/household'

// A new Casa (#487). Refused, the form comes back with why (`erro`) and the
// name typed (`nome`).
export const Route = createFileRoute('/_owner/casas/nova')({
  validateSearch: (search) => ({
    erro: isHouseholdRefusal(search.erro) ? search.erro : undefined,
    nome: typeof search.nome === 'string' ? search.nome : undefined,
  }),
  loader: ({ context }) =>
    withOwnSignIn(context.owner, () => readNewHousehold()),
  component: NewHouseholdPage,
})

function NewHouseholdPage() {
  const { erro, nome } = Route.useSearch()
  return (
    <NewHousehold people={Route.useLoaderData()} refusal={erro} name={nome} />
  )
}
