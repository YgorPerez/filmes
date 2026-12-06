import { createFileRoute } from '@tanstack/react-router'

// The Padrões form of a Casa's page (#489) posts here. Outside `_owner/`, as
// `acao`: `householdDefaultsAction` checks the Dono itself. The import is
// inside the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/casas/$casa/padroes')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveHouseholdDefaults } =
          await import('#/platform/household-defaults')
        return serveHouseholdDefaults(request, params.casa)
      },
    },
  },
})
