import { createFileRoute } from '@tanstack/react-router'

// Pedir filme posts its form here as she taps (#1634): how many films
// pass, written nowhere. Outside `_owner/`, as `enviar`:
// `sessionCountAction` checks the Dono.
export const Route = createFileRoute('/sessoes/nova/contar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveSessionCount } = await import('#/platform/session-count')
        return serveSessionCount(request)
      },
    },
  },
})
