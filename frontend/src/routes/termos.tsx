import { createFileRoute } from '@tanstack/react-router'
import { ABOUT_BACK } from '#/ui/dates'
import { Terms } from '#/ui/terms'

// The Termos de uso (#2533), open to anyone, logged in or not, in the light
// `OutsideShell`: the page is text, and the app shell's tabs would only
// weigh on it. A Dono gets the way back to Sobre o Finder.
export const Route = createFileRoute('/termos')({
  component: TermsPage,
})

function TermsPage() {
  const { owner } = Route.useRouteContext()
  return <Terms back={owner ? ABOUT_BACK : undefined} />
}
