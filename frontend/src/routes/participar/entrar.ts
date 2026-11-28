import { createFileRoute } from '@tanstack/react-router'

// "Não estou na lista" posts here (#399). A server handler: the parent's
// link check runs for pages, so `guestJoinAction` checks the link itself.
// The import is inside the handler, so the browser bundle never sees the
// engine.
export const Route = createFileRoute('/participar/entrar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveGuestJoin } = await import('#/platform/guest-link')
        return serveGuestJoin(request)
      },
    },
  },
})
