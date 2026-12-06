import { createFileRoute } from '@tanstack/react-router'

// A Presente's own Quem já viu? marks on the Link da Sessão post here
// (#543). `linkSeenCheckAction` checks the link itself, and the engine
// stays out of the browser bundle.
export const Route = createFileRoute('/participar/vistos')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveLinkSeenCheck } = await import('#/platform/seen-check')
        return serveLinkSeenCheck(request)
      },
    },
  },
})
