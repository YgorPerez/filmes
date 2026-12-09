import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

// The Chegou page (#1176): `/chegou`, and the next page as it scrolls.
// Shared by the page and the server, so nothing here imports the engine
// outside a handler.

export const ARRIVALS_PATH = '/chegou'

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const arrivalsBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= 200
    ? value
    : undefined

/** A page of what arrived on the Serviços of the logged-in Dono's Casas. */
export const readArrivalsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    before: arrivalsBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appArrivalsPage } = await import('#/platform/arrivals')
    return appArrivalsPage(context.owner.person, data.before)
  })
