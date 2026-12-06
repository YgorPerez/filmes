import { createFileRoute } from '@tanstack/react-router'

// Nova lista posts here (#596). Outside `_owner/`, since the page gate runs
// for pages, not for server handlers: the action checks the Dono itself.
export const Route = createFileRoute('/lista/criar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveCreate } = await import('#/platform/lists')
        return serveCreate(request)
      },
    },
  },
})
