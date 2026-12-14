import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// The Histórico's reads (#1743, map #1740): the logged-in Dono's own
// (`/historico`) and a Perfil's. Shared by the pages and the server, so
// nothing here imports the engine outside a handler.

/** The cursor a read takes: the page before's `next`. */
const beforeOf = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined

/** A page of the logged-in Dono's Histórico, or null when the engine
 * cannot run. A request with no Dono is refused: the page gate does not
 * protect a server function. */
export const readMyHistory = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { before } = (value ?? {}) as Record<string, unknown>
    return { before: beforeOf(before) }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHistoryPage } = await import('#/platform/history')
    const person = context.owner.person
    const page = await appHistoryPage(person, person, data.before)
    return page === 'unknown' ? null : page
  })

/** A page of the Histórico on the Perfil at `handle`, as the logged-in
 * Pessoa (or nobody) sees it; her own in the follower's view only when she
 * asks for it on her own (#1683). Null where she has no Perfil for him or
 * the engine cannot run. */
export const readProfileHistory = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { handle, before, asFollower } = (value ?? {}) as Record<
      string,
      unknown
    >
    return {
      handle: pathSlug(handle),
      before: beforeOf(before),
      asFollower: asFollower === true,
    }
  })
  .handler(async ({ context, data }) => {
    const { appHistoryPage } = await import('#/platform/history')
    const viewer = context.owner?.person ?? null
    const as =
      data.asFollower && viewer === data.handle ? 'follower' : ('self' as const)
    const page = await appHistoryPage(data.handle, viewer, data.before, as)
    return page === 'unknown' ? null : page
  })
