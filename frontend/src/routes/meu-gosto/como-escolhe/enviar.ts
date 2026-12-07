import { createFileRoute } from '@tanstack/react-router'

// Como o app escolhe (#1000) posts here. Outside `_owner/`, since the page
// gate runs for pages, not for server handlers: `choiceSettingsAction`
// checks the Dono itself. The import is inside the handler, so the browser
// bundle never sees the engine.
export const Route = createFileRoute('/meu-gosto/como-escolhe/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveChoiceSettings } =
          await import('#/platform/choice-settings')
        return serveChoiceSettings(request)
      },
    },
  },
})
