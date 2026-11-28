import { createFileRoute } from '@tanstack/react-router'

// Hoje é este (#398): the Cartaz's Confirmar posts here. The import is
// inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/sessoes/$sessao/hoje')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveTonight } = await import('#/platform/tonight')
        return serveTonight(request, params.sessao)
      },
    },
  },
})
