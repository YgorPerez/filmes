import { createServerFn } from '@tanstack/react-start'
import { pathSlug, profileMiddleware } from './owner'

// The Resenhas on a title's page after the first few (#3832). Shared by the page and the server, so nothing here imports
// the engine outside a handler.

/** A page of a title's Resenhas, for whoever reads the page, logged in or
 * not; null when the engine failed. */
export const readTitleWriteups = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => {
    const { id, cursor } = (data ?? {}) as { id?: unknown; cursor?: unknown }
    return {
      id: pathSlug(id),
      cursor: typeof cursor === 'string' && cursor ? cursor : undefined,
    }
  })
  .handler(async ({ context, data }) => {
    const { appTitleWriteups } = await import('#/platform/lists')
    return appTitleWriteups(data.id, context.owner?.person ?? null, data.cursor)
  })
