import { createFileRoute } from '@tanstack/react-router'
import { HouseholdInvitePage } from '#/ui/household-invite'

// The page a Link da Casa opens (#3205). Public, outside the app shell, and
// drawn by no other site: its button enters a Casa. The token is after the
// `#`, so neither this request nor the log has it.
export const Route = createFileRoute('/entrar-na-casa')({
  headers: () => ({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'same-origin',
    'X-Robots-Tag': 'noindex',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
  }),
  component: HouseholdInvitePage,
})
