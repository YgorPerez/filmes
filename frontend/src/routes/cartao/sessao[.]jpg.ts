import { createFileRoute } from '@tanstack/react-router'

// The Link da Sessão's preview card (#1997, map #1993): `?sessao=` and `chave=`, the card's own key (an HMAC over
// the Session and "card"), which the page's `og:image` carries. Any other key, the voting link's too, and a Session
// no longer open are a 404. The JPEG is `private`: its address is a key, and a shared cache must not keep the list
// of a Session after it closes or is deleted.
export const Route = createFileRoute('/cartao/sessao.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const session = url.searchParams.get('sessao') ?? ''
        const chave = url.searchParams.get('chave') ?? ''
        const [{ appSessionCardView }, { cardResponse }, card, lines] =
          await Promise.all([
            import('#/platform/film-page'),
            import('#/platform/card-image'),
            import('#/ui/ds/session-link-card'),
            import('#/ui/billboard-lines'),
          ])
        const found = await appSessionCardView(session, chave)
        if (!found)
          return new Response(null, {
            status: 404,
            headers: { 'Cache-Control': 'no-store' },
          })
        const { PARTICIPATION } = lines
        return cardResponse(request, {
          card: found.card,
          component: card.SessionLinkCard,
          props: {
            title: PARTICIPATION.preview(found.view.owner, []).title,
            count: PARTICIPATION.cardCount(found.view.films.length),
            films: found.view.films,
          },
          personal: true,
        })
      },
    },
  },
})
