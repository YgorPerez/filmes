import { createServerFn } from '@tanstack/react-start'
import { ratingModeSearch } from './gallery-rating'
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

/** The open Sessions where the logged-in Dono is a Presente, for the
 * posters' Indicação (#567). */
export const readNominationSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appNominationSessions } =
      await import('#/platform/gallery-nominate')
    return appNominationSessions(context.owner.person)
  })

/** The Galeria's rating mode (#569): the films the Pessoa of `pessoa` (the
 * Dono's own when absent) has not seen, if the Dono may rate for her. */
export const readRatingMode = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    ratingModeSearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRatingMode } = await import('#/platform/gallery-rating')
    return appRatingMode(context.owner, data)
  })
