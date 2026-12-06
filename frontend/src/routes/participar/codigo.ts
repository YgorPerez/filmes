import { createFileRoute } from '@tanstack/react-router'

// "Tenho um código" posts here (#646). A server handler; the import is
// inside it, so the browser bundle never sees the engine.
export const Route = createFileRoute('/participar/codigo')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveJoinCode } = await import('#/platform/join-code')
        return serveJoinCode(request)
      },
    },
  },
})
