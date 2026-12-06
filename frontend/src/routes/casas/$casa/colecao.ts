import { createFileRoute } from '@tanstack/react-router'

// The Coleção forms of a Casa's page (#656) post here. Outside `_owner/`, as
// `acao`: `householdCollectionAction` checks the Dono itself. The import is
// inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/casas/$casa/colecao')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveHouseholdCollection } =
          await import('#/platform/household-collection')
        return serveHouseholdCollection(request, params.casa)
      },
    },
  },
})
