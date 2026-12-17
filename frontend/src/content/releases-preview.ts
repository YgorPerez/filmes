import { createServerFn } from '@tanstack/react-start'
import { releasesSearch } from './paths'
import { siteOrigin } from './site-origin'

// The Lançamentos' link preview (#2065, map #2059): the page's loader reads its tags here, as a visitor reads the
// page (Nos cinemas by popularity or by date, with the query's genres), whoever is logged in. When the engine cannot
// run, no tag: the site's defaults stay. The import of the engine's side is inside the handler, so the browser bundle
// never sees it.

/** The tags of `/lancamentos` with the query `data`. */
export const readReleasesPreview = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    releasesSearch((data ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ data }) => {
    const [{ appReleasesPreview, releasesPath }, { previewTags }] =
      await Promise.all([
        import('#/platform/releases-card'),
        import('#/platform/title-card'),
      ])
    const [preview, origin] = await Promise.all([
      appReleasesPreview(data),
      siteOrigin(),
    ])
    return previewTags(origin, releasesPath(data), preview)
  })
