import { createFileRoute } from '@tanstack/react-router'

// The forms of Curtidas and comments post here (#602). Outside `_owner/`:
// a visitor reads the pages they are on, and `reactionAction` sends a post
// with nobody logged in to the login itself. The import is inside the
// handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/reacoes/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveReactions } = await import('#/platform/reactions')
        return serveReactions(request)
      },
    },
  },
})
