import { createFileRoute } from '@tanstack/react-router'

// The Dono's Quem já viu? marks post here (#543). Outside `_owner/`, since
// the page gate runs for pages, not for server handlers: `seenCheckAction`
// checks the Dono itself.
export const Route = createFileRoute('/sessoes/$sessao/vistos')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveSeenCheck } = await import('#/platform/seen-check')
        return serveSeenCheck(request, params.sessao)
      },
    },
  },
})
