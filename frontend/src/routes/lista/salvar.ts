import { createFileRoute } from '@tanstack/react-router'

// The editor posts here (#596). Outside `_owner/`, since the page gate runs
// for pages, not for server handlers: the action checks the Dono itself.
export const Route = createFileRoute('/lista/salvar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveSave } = await import('#/platform/lists')
        return serveSave(request)
      },
    },
  },
})
