import { createFileRoute } from '@tanstack/react-router'

// Editar o pedido posts its form here as she taps (#1640): how many films
// pass, written nowhere. Outside `_owner/`, as `enviar`:
// `sessionEditCountAction` checks the Dono.
export const Route = createFileRoute('/sessoes/$sessao/pedido/contar')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveSessionEditCount } =
          await import('#/platform/session-edit-count')
        return serveSessionEditCount(request, params.sessao)
      },
    },
  },
})
