import { createFileRoute } from '@tanstack/react-router'

// The link preview of a watch of her Histórico, the old Diário entry (#2000, map #1993): its card as a 1200×630 JPEG,
// `?pessoa=<handle>&id=<watch>`, read as a visitor (`platform/history-card.ts`); what a visitor may not see is the
// default card. The imports are inside the handler, so the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/historico.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [
          { cardResponse, defaultCardResponse },
          { historyPreviewOf },
          { HistoryLinkCard },
        ] = await Promise.all([
          import('#/platform/card-image'),
          import('#/platform/history-card'),
          import('#/ui/ds/history-link-card'),
        ])
        const query = new URL(request.url).searchParams
        const preview = await historyPreviewOf(
          query.get('pessoa') ?? '',
          query.get('id') ?? '',
        )
        if (preview === null) return defaultCardResponse(request)
        return cardResponse(request, {
          card: preview.card,
          component: HistoryLinkCard,
          props: preview.card.shows,
        })
      },
    },
  },
})
