import { createFileRoute } from '@tanstack/react-router'

// The rating mode's Pronto posts here (#569). Outside `_owner/`, since the
// page gate runs for pages, not for server handlers: `rateModeAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/galeria/avaliar/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveRateMode } = await import('#/platform/gallery-rating')
        return serveRateMode(request)
      },
    },
  },
})
