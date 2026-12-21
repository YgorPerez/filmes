import { createFileRoute } from '@tanstack/react-router'
import { readCredits } from '#/content/film-page'
import { Credits } from '#/ui/login'
import { CREDITS_PATH } from '#/content/paths'
import { OutsideShell } from '#/ui/outside-shell'
import { AppShell } from '#/ui/shell'

// The sources' credits (#292), open to anyone: Você, `/entrar` and the
// Session link's pages link here (#1537). A Dono reads them in the app
// shell, under Você; anyone else gets the bar with the Finder mark alone.
export const Route = createFileRoute('/creditos')({
  loader: () => readCredits(),
  component: CreditsPage,
})

function CreditsPage() {
  const { owner } = Route.useRouteContext()
  const page = <Credits credits={Route.useLoaderData()} />
  if (!owner) return <OutsideShell>{page}</OutsideShell>
  return (
    <AppShell owner={owner} path={CREDITS_PATH} alert={null}>
      {page}
    </AppShell>
  )
}
