import { createFileRoute } from '@tanstack/react-router'

// The same-phone swipe's turns post here (#1482). Outside `_owner/`, since
// the page gate runs for pages, not for server handlers: `phoneVoteAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/sessoes/$sessao/escolher')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { servePhoneVotes } = await import('#/platform/phone-swipe')
        return servePhoneVotes(request, params.sessao)
      },
    },
  },
})
