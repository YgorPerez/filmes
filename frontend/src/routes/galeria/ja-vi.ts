import { createFileRoute } from '@tanstack/react-router'

// The Galeria's one-tap Já vi posts here (#562). Outside `_owner/`, since
// the page gate runs for pages, not for server handlers: `markSeenAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/galeria/ja-vi')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveMarkSeen } = await import('#/platform/gallery-seen')
        return serveMarkSeen(request)
      },
    },
  },
})
