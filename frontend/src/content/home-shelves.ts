import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware, requireOwner } from './owner'
import { GRID_PAGE, ROW_PAGE } from './paths'

// The home's Prateleiras (#654) and a page of one of them (#1479), for the row that loads more as it scrolls and the
// shelf's own page. Shared by the page and the server, so nothing here imports the engine outside a handler.

/** The home's Prateleiras (`appHomeShelves`), for the logged-in Dono. A
 * request with no Dono is refused: the page gate does not protect a
 * server function. */
export const readHomeShelves = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((timeZone: string) =>
    typeof timeZone === 'string' && timeZone.length <= 100
      ? timeZone
      : undefined,
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHomeShelves } = await import('#/platform/sessions')
    return appHomeShelves(context.owner.person, data)
  })

const shelfRequest = (data: unknown) => {
  const given = (data ?? {}) as {
    slug?: unknown
    cursor?: unknown
    size?: unknown
  }
  const slug =
    typeof given.slug === 'string' && given.slug.length <= 80 ? given.slug : ''
  const cursor = Number(given.cursor ?? 0)
  return {
    slug,
    cursor: Number.isInteger(cursor) && cursor >= 0 ? cursor : 0,
    size: given.size === GRID_PAGE ? GRID_PAGE : ROW_PAGE,
  }
}

/** A page of the logged-in Dono's shelf `slug` from `cursor`: 'unknown'
 * for a shelf she has none of today, null when the engine refused. */
export const readShelfPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(shelfRequest)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appShelfPage } = await import('#/platform/sessions')
    return appShelfPage(context.owner.person, data)
  })
