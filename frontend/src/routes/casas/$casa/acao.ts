import { createFileRoute } from '@tanstack/react-router'

// The forms of a Casa's page post here. Outside `_owner/`, since the page
// gate runs for pages, not for server handlers: `householdAction` checks the
// Dono itself. The import is inside the handler, so the browser bundle never
// sees the engine.
export const Route = createFileRoute('/casas/$casa/acao')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveHouseholdAction } = await import('#/platform/households')
        return serveHouseholdAction(request, params.casa)
      },
    },
  },
})
