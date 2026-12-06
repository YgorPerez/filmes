import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

/** The home's Prateleiras (`appHomeShelves`), for the logged-in Dono. A
 * request with no Dono is refused: the page gate does not protect a
 * server function. */
export const readHomeShelves = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appHomeShelves } = await import('#/platform/shelves')
    return appHomeShelves(context.owner.person)
  })
