import { createFileRoute } from '@tanstack/react-router'

// Meu gosto's "Perfil público" switch posts here (#594). Outside `_owner/`,
// since the page gate runs for pages, not for server handlers:
// `profileAction` checks the Dono itself.
export const Route = createFileRoute('/perfil/publico')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveProfileSwitch } = await import('#/platform/profile')
        return serveProfileSwitch(request)
      },
    },
  },
})
