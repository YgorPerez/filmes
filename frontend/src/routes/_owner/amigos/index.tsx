import { createFileRoute } from '@tanstack/react-router'
import { FriendsLanding } from '#/ui/tab-landings'
import { pendingShape } from '#/ui/page-skeleton'

// Amigos' landing (#987): find a Perfil to follow, the Feed, her follows
// and the Pessoas she watches with.
export const Route = createFileRoute('/_owner/amigos/')({
  component: FriendsRoute,
  pendingComponent: pendingShape('list'),
})

function FriendsRoute() {
  return <FriendsLanding handle={Route.useRouteContext().owner.person} />
}
