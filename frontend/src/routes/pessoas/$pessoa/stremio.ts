import { createFileRoute } from '@tanstack/react-router'

// Her Stremio ficha (#698) posts here: connect, disconnect, answer a
// Pergunta do Stremio (also from the home). Outside `_owner/`, since the
// page gate runs for pages, not for server handlers: `stremioFormAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/pessoas/$pessoa/stremio')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveStremioForm } = await import('#/platform/stremio')
        return serveStremioForm(request, params.pessoa)
      },
    },
  },
})
