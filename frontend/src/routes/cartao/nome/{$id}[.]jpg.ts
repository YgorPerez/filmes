import { createFileRoute } from '@tanstack/react-router'

// The name page's link preview (#1996, map #1993): `/nome/<QID>`'s card as a 1200×630 JPEG. It reads the page as a
// visitor, with no Pessoa (ADR 0015), and draws what the page's `head` put in `og:image` (`ui/name-preview.ts`). A
// name out of the Catálogo, or an engine that failed, gets the default card. The imports are inside the handler, so
// the browser bundle and the other routes never load the renderer.
export const Route = createFileRoute('/cartao/nome/{$id}.jpg')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const [
          { cardResponse, defaultCardResponse },
          { appNamePage },
          { NameLinkCard },
        ] = await Promise.all([
          import('#/platform/card-image'),
          import('#/platform/film-page'),
          import('#/ui/ds/name-link-card'),
        ])
        const read = await appNamePage(params.id, null)
        const preview = read === 'unknown' ? null : read.preview
        if (preview === null) return defaultCardResponse(request)
        return cardResponse(request, {
          card: preview.card,
          component: NameLinkCard,
          props: { ...preview.card.shows, description: preview.description },
        })
      },
    },
  },
})
