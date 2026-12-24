import { createFileRoute } from '@tanstack/react-router'

// The link preview of a Perfil (`/u/<handle>`) (#1999, map #1993): her card as a 1200×630 JPEG, read as a visitor
// (`platform/social-card.ts`); the default card where a visitor sees no Perfil. The import is inside the handler, so
// the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/perfil/{$handle}.jpg')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { profileCardResponse } = await import('#/platform/social-card')
        return profileCardResponse(request, params.handle)
      },
    },
  },
})
