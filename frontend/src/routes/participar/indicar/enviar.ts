import { createFileRoute } from '@tanstack/react-router'

// The Indicação posts here (#506). A server handler: the parent's link
// check runs for pages, so `nominateAction` checks the link itself. The
// import is inside the handler, so the browser bundle never sees the
// engine.
export const Route = createFileRoute('/participar/indicar/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveNominate } = await import('#/platform/nominate')
        return serveNominate(request)
      },
    },
  },
})
