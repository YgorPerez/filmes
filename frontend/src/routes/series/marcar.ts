import { createFileRoute } from '@tanstack/react-router'

// The marking forms of Continuar assistindo post here (#520). Outside
// `_owner/`, since the page gate runs for pages, not for server handlers:
// `showAction` checks the Dono itself. The import is inside the handler, so
// the browser bundle never sees the engine.
export const Route = createFileRoute('/series/marcar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveShowAction } = await import('#/platform/show-progress')
        return serveShowAction(request)
      },
    },
  },
})
