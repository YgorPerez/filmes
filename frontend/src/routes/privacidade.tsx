import { createFileRoute } from '@tanstack/react-router'
import { ABOUT_BACK } from '#/ui/dates'
import { PrivacyPolicy } from '#/ui/privacy-policy'

// The privacy policy (#2532), open to anyone and read the same way by a
// visitor and a Dono, like the Termos de uso (#2533): the light bar with the
// Finder mark and the policy, with the way back to Sobre o Finder for a Dono.
export const Route = createFileRoute('/privacidade')({
  component: PrivacyPage,
})

function PrivacyPage() {
  const { owner } = Route.useRouteContext()
  return <PrivacyPolicy back={owner ? ABOUT_BACK : undefined} />
}
