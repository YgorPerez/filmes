import {
  isInviteKey,
  type FriendInviteView,
} from '@filmes/finder/friend-invite'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { profileMiddleware, pathSlug, requireOwner } from './owner'

// The Convite de amizade on the site (#3201): hers on Adicionar, and the one someone opened. Whatever carries the code
// is a POST, so it is in no address the server sees. The import of the server is inside each handler. Client-safe.

const saved = (view: FriendInviteView | null) => {
  if (view === null) throw new Error('invite unavailable')
  return view
}

/** Hers, and whether her Perfil lets her have one. */
export const readFriendInvite = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appInviteView } = await import('#/platform/lists')
    return saved(await appInviteView(context.owner))
  })

/** Makes one when she has none; `open` opens her Perfil first. */
export const makeFriendInvite = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator((data: { open: boolean }) => ({ open: data.open === true }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { serveInvite } = await import('#/platform/lists')
    return saved(await serveInvite(getRequest(), context.owner, data.open))
  })

export const cancelFriendInvite = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { serveInviteCancel } = await import('#/platform/lists')
    if (!(await serveInviteCancel(getRequest(), context.owner)))
      throw new Error('invite not cancelled')
  })

type Link = { handle: string; key: string }

const link = (data: Link) => ({
  handle: pathSlug(data.handle),
  key: isInviteKey(data.key) ? data.key : '',
})

/** Who invites, for whoever opened the link, logged in or not; null when it
 * only opens her Perfil. */
export const readInviter = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator(link)
  .handler(async ({ context, data }) => {
    const { serveInviter } = await import('#/platform/lists')
    return serveInviter(getRequest(), data, context.owner?.person ?? null)
  })

/** Accepts it; `open` opens her closed Perfil first. */
export const acceptOpenedInvite = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator((data: Link & { open: boolean }) => ({
    ...link(data),
    open: data.open === true,
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { serveInviteAccept } = await import('#/platform/lists')
    return serveInviteAccept(getRequest(), context.owner, data)
  })
