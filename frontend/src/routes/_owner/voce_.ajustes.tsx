import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { SettingsLanding } from '#/ui/you-landing'
import { pendingShape } from '#/ui/page-pending'

// Ajustes (#2972), from Você: Reprodução, Avisos, Conta, Dados and, for an
// admin, Operações.
export const Route = createFileRoute('/_owner/voce_/ajustes')({
  component: SettingsRoute,
  pendingComponent: pendingShape('list'),
})

const owner = getRouteApi('/_owner')

function SettingsRoute() {
  const me = Route.useRouteContext().owner
  return (
    <SettingsLanding
      key={me.person}
      handle={me.person}
      admin={me.admin}
      borrowed={me.borrowed}
      pushFailing={owner.useLoaderData() !== null}
    />
  )
}
