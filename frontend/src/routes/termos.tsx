import { createFileRoute } from '@tanstack/react-router'
import { Terms } from '#/ui/terms'
import { OutsideShell } from '#/ui/outside-shell'

// The Termos de uso (#2533), open to anyone, logged in or not, in the light
// `OutsideShell`: the page is text, and the app shell's tabs would only
// weigh on it.
export const Route = createFileRoute('/termos')({
  component: TermsPage,
})

function TermsPage() {
  return (
    <OutsideShell>
      <Terms />
    </OutsideShell>
  )
}
