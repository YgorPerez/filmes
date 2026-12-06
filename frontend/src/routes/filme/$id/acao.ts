import { createFileRoute } from '@tanstack/react-router'

// The film page's forms post here (#473). Outside `_owner/`, since the page
// gate runs for pages, not for server handlers: `filmAction` checks the
// Dono itself. The import is inside the handler, so the browser bundle never
// sees the engine.
export const Route = createFileRoute('/filme/$id/acao')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveFilmAction } = await import('#/platform/film-actions')
        return serveFilmAction(request, params.id)
      },
    },
  },
})
