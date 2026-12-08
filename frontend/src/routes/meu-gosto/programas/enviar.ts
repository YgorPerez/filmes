import { createFileRoute } from '@tanstack/react-router'

// Meu gosto's "Programas" (#635, #1154) posts here: edit one, take one
// out, or bring the fixed ones back.
// Outside `_owner/`, since the page gate runs for pages, not for server
// handlers: `programsAction` checks the Dono itself. The import is inside
// the handler, so the browser bundle never sees the engine.
export const Route = createFileRoute('/meu-gosto/programas/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { servePrograms } = await import('#/platform/programs')
        return servePrograms(request)
      },
    },
  },
})
