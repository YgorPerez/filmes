import type { QueryClient } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { pushAlertQuery, readPushAlert } from './operations'
import { ownerMiddleware, pathSlug } from './owner'
import { listsPage } from './paths'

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
export const readTitleFrame = (
  owner: { admin: boolean } | null,
  queryClient?: QueryClient,
) =>
  Promise.all([
    owner?.admin
      ? queryClient
        ? queryClient.ensureQueryData(pushAlertQuery)
        : readPushAlert()
      : null,
    typeof window === 'undefined' ? readSiteOrigin() : window.location.origin,
  ])

/** Coalesced title page load for `/filme/<id>`, `/serie/<id>`, and the
 * Galeria's film sheet: runs `appFilmPage`, `appFriendsWatched` (when
 * requested and logged in), `appWatchProviders`, and `appFilmSocial` in
 * parallel in a single RPC. */
export const readTitleBundle = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { id, includeFriends } = (data ?? {}) as {
      id?: unknown
      includeFriends?: unknown
    }
    return {
      id: pathSlug(id),
      includeFriends: includeFriends === true,
    }
  })
  .handler(async ({ context, data }) => {
    const { appFilmPage, appFilmSocial, appFriendsWatched, appWatchProviders } =
      await import('#/platform/film-page')
    const [page, friends, providers, social] = await Promise.all([
      appFilmPage(data.id, context.owner),
      data.includeFriends && context.owner !== null
        ? appFriendsWatched(data.id, context.owner)
        : null,
      appWatchProviders(data.id),
      appFilmSocial(data.id, context.owner?.person ?? null),
    ])
    return { page, friends, providers, social }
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
