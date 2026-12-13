import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

// The Resenhas tab of Amigos (#1680): its first page and each page after,
// as the list scrolls. Shared by the page and the server, so nothing here
// imports the engine outside a handler.

/** The `next` of the page before, as the engine gave it; anything else is
 * the first page. */
const cursorOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the Resenhas the logged-in Pessoa sees. */
export const readWriteupsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    cursor: cursorOf((data as { cursor?: unknown } | null)?.cursor),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appWriteupsPage } = await import('#/platform/public-writeups')
    return appWriteupsPage(context.owner.person, data.cursor)
  })
