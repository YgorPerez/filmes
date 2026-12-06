import { createFileRoute } from '@tanstack/react-router'
import { isHouseholdRefusal } from '#/content/household-form'
import { readNewHousehold } from '#/content/households'
import { NewHousehold } from '#/ui/households'

// A new Casa (#487). Refused, the form comes back with why (`erro`) and the
// name typed (`nome`).
export const Route = createFileRoute('/_owner/casas/nova')({
  staticData: { wide: true },
  validateSearch: (search) => ({
    erro: isHouseholdRefusal(search.erro) ? search.erro : undefined,
    nome: typeof search.nome === 'string' ? search.nome : undefined,
  }),
  loader: () => readNewHousehold(),
  component: NewHouseholdPage,
})

function NewHouseholdPage() {
  const { erro, nome } = Route.useSearch()
  return (
    <NewHousehold people={Route.useLoaderData()} refusal={erro} name={nome} />
  )
}
