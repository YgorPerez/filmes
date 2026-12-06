import { createFileRoute } from '@tanstack/react-router'

// The Diário's forms post here (#593). Outside `_owner/`, since the page
// gate runs for pages, not for server handlers: `diaryAction` checks the
// Dono itself. The import is inside the handler, so the browser bundle never
// sees the engine.
export const Route = createFileRoute('/diario/enviar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { serveDiary } = await import('#/platform/diary')
        return serveDiary(request)
      },
    },
  },
})
