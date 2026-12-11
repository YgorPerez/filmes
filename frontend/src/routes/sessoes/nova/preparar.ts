import { createFileRoute } from '@tanstack/react-router'

// Pedir filme's Resumo posts the form here as it opens (#1583): the
// Recomendação is computed, written nowhere, for its Recomendar to take.
// Outside `_owner/`, as `enviar`: `sessionPrepareAction` checks the Dono.
export const Route = createFileRoute('/sessoes/nova/preparar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveSessionPrepare } = await import('#/platform/sessions')
        return serveSessionPrepare(request)
      },
    },
  },
})
