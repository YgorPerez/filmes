import { createFileRoute } from '@tanstack/react-router'

// "Excluir minha conta" (#606): the confirmation page's POST.
export const Route = createFileRoute('/conta/excluir')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveAccountDeletion } =
          await import('#/platform/account-delete')
        return serveAccountDeletion(request)
      },
    },
  },
})
