import { createFileRoute } from '@tanstack/react-router'

// The Como foi page's tap posts here (#581). `quickReactionAction` checks
// the link's key itself; the import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/como-foi/$sessao/$pessoa/enviar')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveQuickReaction } = await import('#/platform/quick-reaction')
        return serveQuickReaction(request, params.sessao, params.pessoa)
      },
    },
  },
})
