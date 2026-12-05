import { createServerFn } from '@tanstack/react-start'
import { gallerySearch } from './gallery-search'
import { ownerMiddleware, requireOwner } from './owner'

/** The Galeria the query asks for, as the logged-in Dono sees it
 * (`galleryPage`): her Já vistos and her Watchlist are the ones "Já vi"
 * and "Na minha lista" read. */
export const readGallery = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    gallerySearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGallery } = await import('#/platform/gallery')
    return appGallery(context.owner.person, data)
  })
