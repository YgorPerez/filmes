import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/sagas/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveOwnerSaga } = await import('#/platform/owner-sagas')
        return serveOwnerSaga(request)
      },
    },
  },
})
