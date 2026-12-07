import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { statsPath } from '#/content/paths'
import { YouLanding } from '#/ui/tab-landings'
import { pendingShape } from '#/ui/page-skeleton'

// Você's landing (#987): who is logged in, her taste, her record, her
// account and devices, Operações for an admin (saying so while the push
// keeps failing), and Sair.
export const Route = createFileRoute('/_owner/voce')({
  component: YouRoute,
  pendingComponent: pendingShape('person'),
})

const owner = getRouteApi('/_owner')

function YouRoute() {
  const me = Route.useRouteContext().owner
  return (
    <YouLanding
      name={me.name}
      email={me.email}
      handle={me.person}
      stats={statsPath(me.person)}
      admin={me.admin}
      pushFailing={owner.useLoaderData() !== null}
    />
  )
}
