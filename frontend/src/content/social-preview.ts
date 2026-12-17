import { createServerFn } from '@tanstack/react-start'
import { pathSlug } from './owner'
import { siteOrigin } from './site-origin'

// The link previews of a Perfil and of a public Lista (#1999, map #1993): the page's loader reads its tags here, as a
// visitor reads them (no viewer, no Conta), whoever is logged in. Where a visitor sees nothing, no tag: the site's
// defaults stay. The import of the engine's side is inside each handler, so the browser bundle never sees it.

/** The tags of `/u/<handle>`. */
export const readProfilePreview = createServerFn({ method: 'GET' })
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const [{ appProfilePreview }, { previewTags }] = await Promise.all([
      import('#/platform/social-card'),
      import('#/platform/title-card'),
    ])
    const [preview, origin] = await Promise.all([
      appProfilePreview(data),
      siteOrigin(),
    ])
    return previewTags(origin, `/u/${encodeURIComponent(data)}`, preview)
  })

/** The tags of `/u/<handle>/lista/<id>`. */
export const readListPreview = createServerFn({ method: 'GET' })
  .validator((data: unknown) => {
    const { handle, id } = (data ?? {}) as { handle?: unknown; id?: unknown }
    return { handle: pathSlug(handle), id: pathSlug(id) }
  })
  .handler(async ({ data }) => {
    const [{ appListPreview }, { previewTags }] = await Promise.all([
      import('#/platform/social-card'),
      import('#/platform/title-card'),
    ])
    const [preview, origin] = await Promise.all([
      appListPreview(data.handle, data.id),
      siteOrigin(),
    ])
    return previewTags(
      origin,
      `/u/${encodeURIComponent(data.handle)}/lista/${encodeURIComponent(data.id)}`,
      preview,
    )
  })
