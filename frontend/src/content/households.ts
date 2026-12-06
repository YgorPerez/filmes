import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// What the Casa pages read (#487), as the logged-in Dono: the engine shows
// her only the Casas she is in. A request with no Dono is refused: the page
// gate does not protect a server function.

/** `/casas`: her Casas (`householdsList`). */
export const readHouseholdsList = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appHouseholdsList } = await import('#/platform/households')
    return appHouseholdsList(context.owner)
  })

/** `/casas/nova`: the Pessoas she can put in it (`newHouseholdPage`). */
export const readNewHousehold = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appNewHouseholdPage } = await import('#/platform/households')
    return appNewHouseholdPage(context.owner)
  })

/** `/casas/<slug>`: the Casa (`householdPage`). */
export const readHouseholdPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdPage } = await import('#/platform/households')
    return appHouseholdPage(data, context.owner)
  })
