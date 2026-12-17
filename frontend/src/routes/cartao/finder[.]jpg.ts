import { createFileRoute } from '@tanstack/react-router'

// The default link preview (#1994, map #1993): the card every page shows in WhatsApp until it has its own, drawn
// from `DefaultLinkCard` as a 1200×630 JPEG. A page's card is a route like this one under `/cartao/`: it reads as a
// visitor what its page reads, and hands the card and its props to `cardResponse`. The import is inside the
// handler, so the browser bundle and the other routes never load the renderer.
export const Route = createFileRoute('/cartao/finder.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { defaultCardResponse } = await import('#/platform/card-image')
        return defaultCardResponse(request)
      },
    },
  },
})
