import { createFileRoute } from '@tanstack/react-router'

// A guest's Letterboxd or Trakt posts here (#399; an upload is multipart).
// A server handler: the parent's link check runs for pages, so
// `guestImportAction` checks the link and the guest itself. The import is
// inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/participar/importar/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveGuestImport } = await import('#/platform/guest-link')
        return serveGuestImport(request)
      },
    },
  },
})
