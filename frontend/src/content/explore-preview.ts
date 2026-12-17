import { createServerFn } from '@tanstack/react-start'
import { gallerySearch } from './gallery-search'
import { siteOrigin } from './site-origin'

// Explorar's link preview (#2064, map #2059): the page's loader reads its tags here, as a visitor reads the page (the
// Catálogo by votes, with the query's filters a visitor has), whoever is logged in. When the engine cannot run, no
// tag: the site's defaults stay. The import of the engine's side is inside the handler, so the browser bundle never
// sees it.

/** The tags of `/explorar` with the query `data`. */
export const readExplorePreview = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    gallerySearch((data ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ data }) => {
    const [{ appExplorePreview, explorePath }, { previewTags }] =
      await Promise.all([
        import('#/platform/explore-card'),
        import('#/platform/title-card'),
      ])
    const [preview, origin] = await Promise.all([
      appExplorePreview(data),
      siteOrigin(),
    ])
    return previewTags(origin, explorePath(data), preview)
  })
