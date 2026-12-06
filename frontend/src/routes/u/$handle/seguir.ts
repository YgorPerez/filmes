import { createFileRoute } from '@tanstack/react-router'

// The follow button of `/u/<handle>` posts here (#599). A server handler,
// which the page gate does not cover: `followAction` checks the Dono itself.
export const Route = createFileRoute('/u/$handle/seguir')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveFollow } = await import('#/platform/follows')
        return serveFollow(request, params.handle)
      },
    },
  },
})
