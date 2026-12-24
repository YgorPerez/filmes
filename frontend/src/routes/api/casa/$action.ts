import { createFileRoute } from '@tanstack/react-router'
import { isHouseholdShareAction } from '#/content/household-share'

export const Route = createFileRoute('/api/casa/$action')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (isHouseholdShareAction(params.action)) {
          const { serveHouseholdShare } =
            await import('#/platform/household-share')
          return serveHouseholdShare(request, params.action)
        }
        const { serveHouseholdLogin } = await import('#/platform/households')
        return serveHouseholdLogin(request, params.action)
      },
    },
  },
})
