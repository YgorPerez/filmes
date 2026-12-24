import { createFileRoute } from '@tanstack/react-router'

// The Como foi link's preview card (#1998, map #1993): `?filme=`, a film of the Catálogo, drawn as "Como foi <filme>?"
// with its poster. The card is the film's alone, so its address carries neither the link's key nor the Presente:
// a link-preview service's logs keep the image's address, and this one opens nothing. A film the Catálogo does not
// have is a 404.
export const Route = createFileRoute('/cartao/como-foi.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const id = new URL(request.url).searchParams.get('filme') ?? ''
        const [
          { appQuickReactionCardFilm },
          { cardResponse },
          card,
          labels,
          { quickReactionCard },
        ] = await Promise.all([
          import('#/platform/imports'),
          import('#/platform/card-image'),
          import('#/ui/ds/quick-reaction-card'),
          import('#/ui/quick-reaction-labels'),
          import('#/ui/quick-reaction-preview'),
        ])
        const film = /^tt\d+$/u.test(id)
          ? await appQuickReactionCardFilm(id)
          : null
        if (!film)
          return new Response(null, {
            status: 404,
            headers: { 'Cache-Control': 'no-store' },
          })
        const { preview } = labels.QUICK_REACTION
        return cardResponse(request, {
          card: quickReactionCard(film),
          component: card.QuickReactionCard,
          props: {
            title: preview.title(film.title),
            line: preview.description,
            film,
          },
        })
      },
    },
  },
})
