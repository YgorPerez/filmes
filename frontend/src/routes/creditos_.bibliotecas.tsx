import { createFileRoute } from '@tanstack/react-router'
import { CREDITS_PATH } from '#/ui/feed'
import { OutsideShell } from '#/ui/outside-shell'
import { AppShell } from '#/ui/shell'
import { ThirdPartyNotices } from '#/ui/third-party-notices'

// The third-party notices of the optional media libraries (#2591), open to
// anyone and linked from `/creditos`, in the same shells.
export const Route = createFileRoute('/creditos_/bibliotecas')({
  component: NoticesPage,
})

function NoticesPage() {
  const { owner } = Route.useRouteContext()
  if (!owner)
    return (
      <OutsideShell>
        <ThirdPartyNotices />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path={CREDITS_PATH} alert={null}>
      <ThirdPartyNotices />
    </AppShell>
  )
}
