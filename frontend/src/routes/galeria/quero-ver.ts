import { createFileRoute } from '@tanstack/react-router'

// The Galeria's "Quero ver" posts here (#566). Outside `_owner/`, since the
// page gate runs for pages, not for server handlers: `toggleWatchlistAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/galeria/quero-ver')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveToggleWatchlist } =
          await import('#/platform/gallery-watchlist')
        return serveToggleWatchlist(request)
      },
    },
  },
})
