import { createFileRoute } from '@tanstack/react-router'

// The link preview of a watch of her Histórico, the old Diário entry (#2000, map #1993): its card as a 1200×630 JPEG,
// `?pessoa=<handle>&id=<watch>`, read as a visitor (`platform/history-card.ts`). The import is inside the handler, so
// the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/historico.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { historyCardResponse } = await import('#/platform/history-card')
        return historyCardResponse(request)
      },
    },
  },
})
