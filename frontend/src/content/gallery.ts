import { createServerFn } from '@tanstack/react-start'
import { searchParam } from './catalog-search'
import { ratingModeSearch, gallerySearch } from './gallery-search'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import type { TagAnswer } from '#/platform/catalog-search'

/** What a page of a list asks for: the query and the cursor the last
 * page gave (none for the first, #894). */
function pageQuery<S>(read: (search: Record<string, unknown>) => S) {
  return (value: unknown) => {
    const { search, cursor } = (value ?? {}) as {
      search?: unknown
      cursor?: unknown
    }
    return {
      search: read((search ?? {}) as Record<string, unknown>),
      ...(typeof cursor === 'string' &&
        cursor !== '' && { cursor: cursor.slice(0, 2000) }),
    }
  }
}

/** A page of the Galeria the query asks for, as the logged-in Dono sees it
 * (`galleryPage`): her Já vistos and her Watchlist are the ones "Já vi"
 * and "Na minha lista" read. */
export const readGallery = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pageQuery(gallerySearch))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGallery } = await import('#/platform/catalog-search')
    return appGallery(context.owner.person, data.search, data.cursor)
  })

// The grid and its two menus share a request on entry. Filter changes
// and later pages still read the grid alone.
export const readExploreLanding = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    gallerySearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const viewer = context.owner.person
    const [{ appGallery }, { appArrivalsPage }, { appNominationSessions }] =
      await Promise.all([
        import('#/platform/catalog-search'),
        import('#/platform/catalog-search'),
        import('#/platform/nominate'),
      ])
    const [gallery, arrivals, sessions] = await Promise.all([
      appGallery(viewer, data),
      appArrivalsPage(viewer).catch(() => null),
      appNominationSessions(viewer).catch(() => []),
    ])
    return { gallery, arrivals, sessions }
  })

/** What film `id`'s poster says now for the logged-in Dono (#1695): her
 * Já visto and the list it is on, after an action in its sheet or page. */
export const readPosterMark = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPosterMark } = await import('#/platform/catalog-search')
    return appPosterMark(context.owner.person, data)
  })

/** How many films the Galeria's filters leave (#989), for the filter
 * sheet's button as she taps: about `pessoa` in the rating mode, the
 * logged-in Dono otherwise. */
export const readGalleryCount = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { search, pessoa } = (value ?? {}) as {
      search?: unknown
      pessoa?: unknown
    }
    return {
      search: gallerySearch((search ?? {}) as Record<string, unknown>),
      ...(typeof pessoa === 'string' &&
        /^[a-z0-9][a-z0-9-]{0,63}$/.test(pessoa) && { pessoa }),
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGalleryCount } = await import('#/platform/catalog-search')
    return appGalleryCount(context.owner.person, data.search, data.pessoa)
  })

/** The open Sessions where the logged-in Dono is a Presente, for the
 * posters' Indicação (#567). */
export const readNominationSessions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appNominationSessions } = await import('#/platform/nominate')
    return appNominationSessions(context.owner.person)
  })

/** The Galeria's rating mode (#569): a page of the films the Pessoa of
 * `pessoa` (the Dono's own when absent) has not seen, if the Dono may rate
 * for her. */
export const readRatingMode = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pageQuery(ratingModeSearch))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appRatingMode } = await import('#/platform/catalog-search')
    return appRatingMode(context.owner, data.search, data.cursor)
  })

/** The Galeria's saga and credit searches (#1692). */
export const readFilterItems = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { field, query } = (value ?? {}) as Record<string, unknown>
    const text = searchParam(query)
    if (
      text === undefined ||
      (field !== 'sagas' && field !== 'composers' && field !== 'studios')
    )
      throw new Error('invalid filter search')
    return { field, query: text } as const
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFilterItems } = await import('#/platform/catalog-search')
    return appFilterItems(data.field, data.query)
  })

// The tag picker's search as the Dono types (#588): a server function over
// the engine's `searchTags`.

const readTagSearch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const text = searchParam(value)
    if (text === undefined) throw new Error('query required')
    return text
  })
  .handler(async ({ context, data }): Promise<TagAnswer> => {
    requireOwner(context.owner)
    const { appTagSearch } = await import('#/platform/people')
    return appTagSearch(data)
  })

/** The tags whose name or pt-BR label has `text`. */
export const searchTagsFor = (text: string): Promise<TagAnswer> =>
  readTagSearch({ data: text })
