import { createFileRoute } from '@tanstack/react-router'
import { OutsideShell } from '#/ui/outside-shell'
import { PrivacyPolicy } from '#/ui/privacy-policy'

// The privacy policy (#2532), open to anyone and read the same way by a
// visitor and a Dono, like the Termos de uso (#2533): the light bar with the
// Finder mark and the policy.
export const Route = createFileRoute('/privacidade')({
  component: PrivacyPage,
})

function PrivacyPage() {
  return (
    <OutsideShell>
      <PrivacyPolicy />
    </OutsideShell>
  )
}
