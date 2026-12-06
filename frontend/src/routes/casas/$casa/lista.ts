import { createFileRoute } from '@tanstack/react-router'

// The Lista da Casa's forms (#502) post here, from the Casa's page and the
// Cartaz cards. Outside `_owner/`, as the Casa's other forms:
// `householdListAction` checks the Dono itself. The import is inside the
// handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/casas/$casa/lista')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveHouseholdList } = await import('#/platform/household-list')
        return serveHouseholdList(request, params.casa)
      },
    },
  },
})
