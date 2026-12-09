import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import { listsPage } from './paths'

/** What `/filme/<id>` shows (`filmPage`), with the logged-in Dono's own
 * part. A request with no Dono is refused: the page gate does not protect
 * a server function. */
export const readFilmPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFilmPage } = await import('#/platform/film-page')
    return appFilmPage(data, context.owner)
  })

/** "Amigos que viram" on `/filme/<id>` (#600), for the logged-in Dono. */
export const readFriendsWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFriendsWatched } = await import('#/platform/film-page')
    return appFriendsWatched(data, context.owner)
  })

/** "Onde assistir" on `/filme/<id>` (#990), for the logged-in Dono. */
export const readWatchProviders = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appWatchProviders } = await import('#/platform/film-page')
    return appWatchProviders(data)
  })

/** "Em N Listas" and "Nos Favoritos de" on `/filme/<id>` (#1174), as the
 * logged-in Pessoa may see them. */
export const readFilmSocial = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appFilmSocial } = await import('#/platform/film-page')
    return appFilmSocial(data, context.owner?.person ?? null)
  })

/** A page of `/filme/<id>/listas` (#1174): every public Lista with the
 * film that the logged-in Pessoa may see. */
export const readFilmLists = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { id, page } = (data ?? {}) as { id?: unknown; page?: unknown }
    return { id: pathSlug(id), page: listsPage(page) }
  })
  .handler(async ({ context, data }) => {
    const { appFilmLists } = await import('#/platform/film-page')
    return appFilmLists(data.id, context.owner?.person ?? null, data.page)
  })
