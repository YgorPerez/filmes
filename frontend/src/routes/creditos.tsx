import { createFileRoute } from '@tanstack/react-router'
import { readCredits } from '#/content/film-page'
import { YOU_BACK } from '#/ui/dates'
import { Credits } from '#/ui/login'
import { CreditsShell } from '#/ui/credits-shell'

// The sources' credits (#292), open to anyone: Você, `/entrar` and the
// Session link's pages link here (#1537). A Dono reads them in the app
// shell, with the way back to Você; anyone else gets the bar with the Finder mark alone.
export const Route = createFileRoute('/creditos')({
  loader: () => readCredits(),
  component: CreditsPage,
})

function CreditsPage() {
  const { owner } = Route.useRouteContext()
  return (
    <CreditsShell owner={owner}>
      <Credits
        credits={Route.useLoaderData()}
        back={owner ? YOU_BACK : undefined}
      />
    </CreditsShell>
  )
}
