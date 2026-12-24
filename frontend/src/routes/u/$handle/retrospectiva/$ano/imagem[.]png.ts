import { createFileRoute } from '@tanstack/react-router'
import { publicYearInReviewPath } from '#/content/paths'
import { pathYear } from '#/content/stats'

// The Retrospectiva's share image (#628): `imagem.png` is the link's
// preview (1200×630) and `imagem.png?formato=story` the phone's story
// (1080×1920), drawn on the server from her public Retrospectiva, each
// with the page's `?tipo=` (#3324). The import is inside the handler, so the browser bundle and the other routes
// never load the renderer.
export const Route = createFileRoute(
  '/u/$handle/retrospectiva/$ano/imagem.png',
)({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const year = pathYear(params.ano)
        if (year === null) return new Response(null, { status: 404 })
        const { serveYearInReviewImage } =
          await import('#/platform/year-in-review-image')
        return serveYearInReviewImage(request, {
          handle: params.handle,
          year,
          path: publicYearInReviewPath(params.handle, year),
        })
      },
    },
  },
})
