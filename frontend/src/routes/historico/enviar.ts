import { createFileRoute } from '@tanstack/react-router'

// The Histórico's forms post here (#1743). Outside `_owner/`, since the
// page gate runs for pages, not for server handlers: `historyAction` checks
// the Dono itself. The import is inside the handler, so the browser bundle
// never sees the engine.
export const Route = createFileRoute('/historico/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveHistory } = await import('#/platform/history')
        return serveHistory(request)
      },
    },
  },
})
