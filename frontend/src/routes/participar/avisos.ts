import { createFileRoute } from '@tanstack/react-router'

// The Session link's "Quer um lembrete amanhã" posts here by `fetch`
// (#583). `linkPushAction` checks the origin and the link itself; the
// import is inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/participar/avisos')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveLinkPush } = await import('#/platform/link-push')
        return serveLinkPush(request)
      },
    },
  },
})
