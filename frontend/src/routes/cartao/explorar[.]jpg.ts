import { createFileRoute } from '@tanstack/react-router'

// The link preview of Explorar (#2064, map #2059): its card as a 1200×630 JPEG, the first posters of the page with
// the same query (`/cartao/explorar.jpg?genero=Horror`), read as a visitor (`platform/explore-card.ts`); the default
// card when the engine cannot run. The imports are inside the handler, so the browser bundle never loads the renderer.
export const Route = createFileRoute('/cartao/explorar.jpg')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [
          { gallerySearch },
          { appExplorePreview },
          { mosaicCardResponse },
        ] = await Promise.all([
          import('#/content/gallery-search'),
          import('#/platform/explore-card'),
          import('#/platform/mosaic-card'),
        ])
        const query = new URL(request.url).searchParams
        const search = gallerySearch(Object.fromEntries(query))
        return mosaicCardResponse(request, await appExplorePreview(search))
      },
    },
  },
})
