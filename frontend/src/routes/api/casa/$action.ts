import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/casa/$action')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveHouseholdLogin } =
          await import('#/platform/household-login')
        return serveHouseholdLogin(request, params.action)
      },
    },
  },
})
