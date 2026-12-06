import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { engineSort, releasesOrder } from './releases-address'

/** What `/lancamentos` shows (`appReleases`), for the logged-in Dono. A
 * request with no Dono is refused: the page gate does not protect a
 * server function. */
export const readReleases = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(releasesOrder)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appReleases } = await import('#/platform/releases')
    return appReleases(context.owner.person, engineSort(data))
  })
