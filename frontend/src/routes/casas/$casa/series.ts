import { createFileRoute } from '@tanstack/react-router'

// The Progresso da Casa's forms (#526) post here: "Vimos", the marking
// sheet and the undo of a Casa's Continuar assistindo. Outside `_owner/`,
// as the Casa's other forms: `householdShowAction` checks the Dono itself.
// The import is inside the handler, so the browser bundle never sees the
// engine.
export const Route = createFileRoute('/casas/$casa/series')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveHouseholdShows } =
          await import('#/platform/household-shows')
        return serveHouseholdShows(request, params.casa)
      },
    },
  },
})
