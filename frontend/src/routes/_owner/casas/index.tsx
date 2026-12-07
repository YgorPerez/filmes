import { createFileRoute } from '@tanstack/react-router'
import {
  isHouseholdsNotice,
  isHouseholdsRefusal,
} from '#/content/household-form'
import { readHouseholdsList } from '#/content/households'
import { HouseholdList } from '#/ui/households'
import { pendingShape } from '#/ui/page-skeleton'

// The Casas the Dono is in (#487), under the Pessoas tab. `feito=excluida`:
// one was just deleted; `erro=casa`: the Casa a form was about is gone.
export const Route = createFileRoute('/_owner/casas/')({
  validateSearch: (search) => ({
    feito: isHouseholdsNotice(search.feito) ? search.feito : undefined,
    erro: isHouseholdsRefusal(search.erro) ? search.erro : undefined,
  }),
  loader: () => readHouseholdsList(),
  component: HouseholdsPage,
  pendingComponent: pendingShape('list'),
})

function HouseholdsPage() {
  const { feito, erro } = Route.useSearch()
  return (
    <HouseholdList
      households={Route.useLoaderData()}
      deleted={feito === 'excluida'}
      gone={erro === 'casa'}
    />
  )
}
