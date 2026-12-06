import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

/** What goes, for the page (`accountDeletion`); null when this server
 * cannot delete a Conta. */
export const readAccountDeletion = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appAccountDeletion } = await import('#/platform/account-delete')
    return appAccountDeletion(context.owner)
  })
