import { createFileRoute } from '@tanstack/react-router'

// The link preview of a series' page (`/serie/<id>`) (#1995, map #1993): the title's card as a 1200×630 JPEG, read as a visitor
// (`platform/title-card.ts`). The import is inside the handler, so the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/serie/{$id}.jpg')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { titleCardResponse } = await import('#/platform/title-card')
        return titleCardResponse(request, params.id)
      },
    },
  },
})
