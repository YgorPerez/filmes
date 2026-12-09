import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { readPushAlert } from './operations'
import { ownerMiddleware, pathSlug } from './owner'

/** The film's and the series' page keep out of the search engines (#1175):
 * anyone opens them, logged in or not. */
export const TITLE_HEADERS = { 'X-Robots-Tag': 'noindex' }

/** The site's own address, for the page's share link (#1175): the
 * configured origin, else the request's. */
const readSiteOrigin = createServerFn({ method: 'GET' }).handler(async () => {
  const { serverEnv } = await import('#/platform/server-env')
  return serverEnv().APP_ORIGIN ?? new URL(getRequest().url).origin
})

/** What a title's page reads beside the title: the admin's push strip
 * and the site's address, the browser's own once the page is there. */
export const readTitleFrame = (owner: { admin: boolean } | null) =>
  Promise.all([
    owner?.admin ? readPushAlert() : null,
    typeof window === 'undefined' ? readSiteOrigin() : window.location.origin,
  ])

/** What `/filme/<id>` shows (`filmPage`), with the logged-in Dono's own
 * part; with no Dono, the Catálogo's part alone (#1175): the engine reads
 * nothing of any Pessoa without a viewer. */
export const readFilmPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appFilmPage } = await import('#/platform/film-page')
    return appFilmPage(data, context.owner)
  })

/** "Amigos que viram" on `/filme/<id>` (#600), for the logged-in Dono;
 * null with nobody logged in, who follows no one (#1175). */
export const readFriendsWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    if (context.owner === null) return null
    const { appFriendsWatched } = await import('#/platform/film-page')
    return appFriendsWatched(data, context.owner)
  })

/** "Onde assistir" on `/filme/<id>` (#990): the Catálogo's, so open to
 * anyone (#1175). */
export const readWatchProviders = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ data }) => {
    const { appWatchProviders } = await import('#/platform/film-page')
    return appWatchProviders(data)
  })
