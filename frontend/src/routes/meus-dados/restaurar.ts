import { createFileRoute } from '@tanstack/react-router'

// "Restaurar de um pacote" (#642) posts here from Meu gosto. Outside
// `_owner/`, since the page gate runs for pages, not for server handlers:
// `restoreAction` checks the Dono itself.
export const Route = createFileRoute('/meus-dados/restaurar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveRestore } = await import('#/platform/my-data-restore')
        return serveRestore(request)
      },
    },
  },
})
