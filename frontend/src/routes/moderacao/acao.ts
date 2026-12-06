import { createFileRoute } from '@tanstack/react-router'

// The Moderação forms post here (#604): Denunciar and Bloquear from a
// Perfil, Desbloquear from Meu gosto, the admins' answers from Operações.
// Outside `_owner/`: `moderationAction` checks the Dono itself.
export const Route = createFileRoute('/moderacao/acao')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveModerationAction } = await import('#/platform/moderation')
        return serveModerationAction(request)
      },
    },
  },
})
