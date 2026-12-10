import { createFileRoute } from '@tanstack/react-router'

// Como foi's Trazer gosto posts here (#1356). `quickReactionImportAction`
// checks the key itself; the import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/como-foi/$sessao/$pessoa/gosto/enviar')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { serveQuickReactionImport } =
          await import('#/platform/quick-reaction')
        return serveQuickReactionImport(request, params.sessao, params.pessoa)
      },
    },
  },
})
