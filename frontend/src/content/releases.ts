import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { releasesSearch } from './releases-address'

/** What `/lancamentos` shows (`appReleases`), for the logged-in Dono, with
 * the order and the filters of the address. A request with no Dono is
 * refused: the page gate does not protect a server function. */
export const readReleases = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    releasesSearch(
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)
        : {},
    ),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appReleases } = await import('#/platform/releases')
    return appReleases(context.owner.person, data)
  })
