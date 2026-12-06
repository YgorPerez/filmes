import { createFileRoute } from '@tanstack/react-router'

// Copiar para mim posts here (#596). Outside `_owner/`, since the page gate runs
// for pages, not for server handlers: the action checks the Dono itself.
export const Route = createFileRoute('/lista/clonar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveClone } = await import('#/platform/lists')
        return serveClone(request)
      },
    },
  },
})
