import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

// The Feed (#599): `/feed`, and "Carregar mais" asking for the next page.
// Shared by the page and the server, so nothing here imports the engine
// outside a handler.

/** `?antes=` of `/feed`: the `next` of the page before, as the engine gave
 * it; anything else is the first page. */
export const feedBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the logged-in Pessoa's Feed. */
export const readFeedPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    before: feedBefore((data as { before?: unknown } | null)?.before),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appFeedPage } = await import('#/platform/feed')
    return appFeedPage(context.owner.person, data.before)
  })

/** The first rows of the logged-in Pessoa's "Também viram" (#1681). */
export const readFeedWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appWatchedRows } = await import('#/platform/feed')
    return appWatchedRows(context.owner.person)
  })
