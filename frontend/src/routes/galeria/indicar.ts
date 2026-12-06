import { createFileRoute } from '@tanstack/react-router'

// The Galeria's Indicação posts here (#567). Outside `_owner/`, since the
// page gate runs for pages, not for server handlers:
// `nominateFromGalleryAction` checks the Dono itself. The import is inside
// the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/galeria/indicar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveNominateFromGallery } =
          await import('#/platform/gallery-nominate')
        return serveNominateFromGallery(request)
      },
    },
  },
})
