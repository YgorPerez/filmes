import { createFileRoute } from '@tanstack/react-router'

// "Queremos ver" of the Link da Sessão's film sheet posts here (#502). A
// server handler: the parent's link check runs for pages, so
// `linkListAction` checks the link itself. The import is inside the
// handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/participar/lista')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveLinkList } = await import('#/platform/household-list-link')
        return serveLinkList(request)
      },
    },
  },
})
