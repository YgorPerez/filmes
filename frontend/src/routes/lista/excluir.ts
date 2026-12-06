import { createFileRoute } from '@tanstack/react-router'

// Excluir lista posts here (#596). Outside `_owner/`, since the page gate runs
// for pages, not for server handlers: the action checks the Dono itself.
export const Route = createFileRoute('/lista/excluir')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveRemove } = await import('#/platform/lists')
        return serveRemove(request)
      },
    },
  },
})
