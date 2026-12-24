import { createFileRoute } from '@tanstack/react-router'
import { readNotices } from '#/content/notices'
import { CreditsShell } from '#/ui/credits-shell'
import { ThirdPartyNotices } from '#/ui/third-party-notices'

// The third-party notices of the optional media libraries (#2591), open to
// anyone and linked from `/creditos`, in the same shells.
export const Route = createFileRoute('/creditos_/bibliotecas')({
  loader: () => readNotices(),
  component: NoticesPage,
})

function NoticesPage() {
  return (
    <CreditsShell owner={Route.useRouteContext().owner}>
      <ThirdPartyNotices notices={Route.useLoaderData()} />
    </CreditsShell>
  )
}
