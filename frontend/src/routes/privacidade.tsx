import { createFileRoute } from '@tanstack/react-router'
import { SiteFooter } from '#/ui/site-footer'
import { OutsideShell } from '#/ui/outside-shell'
import { PrivacyPolicy } from '#/ui/privacy-policy'

// The privacy policy (#2532), open to anyone and read the same way by a
// visitor and a Dono: the light bar with the Finder mark, the policy and the
// footer with the terms, the credits and the privacy address.
export const Route = createFileRoute('/privacidade')({
  component: PrivacyPage,
})

function PrivacyPage() {
  return (
    <OutsideShell>
      <PrivacyPolicy />
      <SiteFooter />
    </OutsideShell>
  )
}
