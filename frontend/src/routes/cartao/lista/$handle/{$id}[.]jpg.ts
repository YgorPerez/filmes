import { createFileRoute } from '@tanstack/react-router'

// The link preview of a public Lista (`/u/<handle>/lista/<id>`) (#1999, map #1993): its card as a 1200×630 JPEG,
// read as a visitor (`platform/social-card.ts`); the default card where a visitor sees no such Lista. The import is
// inside the handler, so the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/lista/$handle/{$id}.jpg')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { listCardResponse } = await import('#/platform/social-card')
        return listCardResponse(request, params.handle, params.id)
      },
    },
  },
})
