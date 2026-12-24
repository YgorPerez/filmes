import { createFileRoute } from '@tanstack/react-router'

// The link preview of the Lançamentos (#2065, map #2059): its card as a 1200×630 JPEG, the first posters of Nos
// cinemas with the page's query (`/cartao/lancamentos.jpg?genero=Drama`), read as a visitor
// (`platform/releases-card.ts`); the default card when the engine cannot run or nothing is in cinemas. The imports
// are inside the handler, so the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/lancamentos.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [
          { releasesSearch },
          { releasesPage },
          { releasesPreview },
          { mosaicCardResponse },
        ] = await Promise.all([
          import('#/content/paths'),
          import('#/content/gallery'),
          import('#/platform/releases-card'),
          import('#/platform/mosaic-card'),
        ])
        const query = new URL(request.url).searchParams
        const search = releasesSearch(Object.fromEntries(query))
        const page = await releasesPage(null, search)
        return mosaicCardResponse(
          request,
          page === null ? null : releasesPreview(search, page),
        )
      },
    },
  },
})
