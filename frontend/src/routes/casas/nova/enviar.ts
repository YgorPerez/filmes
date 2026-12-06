import { createFileRoute } from '@tanstack/react-router'

// The new-Casa form (`/casas/nova`) posts here. Outside `_owner/`, since the
// page gate runs for pages, not for server handlers: `householdCreateAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/casas/nova/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveHouseholdCreate } = await import('#/platform/households')
        return serveHouseholdCreate(request)
      },
    },
  },
})
