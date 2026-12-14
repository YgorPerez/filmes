import { createFileRoute } from '@tanstack/react-router'

// Meu gosto's "Mostrar a quem me segue tudo que eu vi" posts here (#1681,
// map #1676). Outside `_owner/`, since the page gate runs for pages, not
// for server handlers: `showHistoryAction` checks the Dono itself.
export const Route = createFileRoute('/perfil/viu')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveShowHistory } = await import('#/platform/profile')
        return serveShowHistory(request)
      },
    },
  },
})
