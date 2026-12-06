import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// What the Coleção of a Casa's page reads (#656), as the logged-in Dono: a
// request with no Dono is refused, as the other Casa reads.

/** The Casa's Coleção; null when the engine cannot read it here. */
export const readHouseholdCollection = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdCollection } =
      await import('#/platform/household-collection')
    return appHouseholdCollection(data, context.owner)
  })
