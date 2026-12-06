import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// What the Estatísticas of a Casa's page read (#626), as the logged-in
// Dono: a request with no Dono is refused, as the other Casa reads.

/** The Casa's group stats; null when the engine cannot read them here or
 * the Casa is not hers (the page is the 404 then anyway). */
export const readHouseholdStats = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdStats } = await import('#/platform/household-stats')
    return appHouseholdStats(data, context.owner.person)
  })
