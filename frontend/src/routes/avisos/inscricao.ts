import { createFileRoute } from '@tanstack/react-router'

// Meu gosto's "Avisos neste aparelho" posts here by `fetch` (#582):
// subscribe, take out, or pick the Aviso kinds of one of her browsers.
// `pushAction` checks the Dono and the origin itself; the import is inside
// the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/avisos/inscricao')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { servePush } = await import('#/platform/push')
        return servePush(request)
      },
    },
  },
})
