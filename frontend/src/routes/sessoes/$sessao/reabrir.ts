import { createFileRoute } from '@tanstack/react-router'

// The Cartaz's ⋯ undoes tonight's film here (#1511): the Votos open
// again. The import is inside the handler, so the browser bundle never
// sees the engine.
export const Route = createFileRoute('/sessoes/$sessao/reabrir')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveReopen } = await import('#/platform/tonight')
        return serveReopen(request, params.sessao)
      },
    },
  },
})
