import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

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
