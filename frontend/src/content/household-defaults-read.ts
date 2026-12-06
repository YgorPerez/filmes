import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

// What the Padrões of a Casa's page read (#489): the Climas to choose from.
// A request with no Dono is refused, as the other Casa reads.

/** The Climas, and the ones "Nada de" can turn away; null when the engine
 * cannot run here. */
export const readDefaultsChoices = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appDefaultsChoices } = await import('#/platform/household-defaults')
    return appDefaultsChoices()
  })
