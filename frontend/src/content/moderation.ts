import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireAdmin, requireOwner } from './owner'

// What the Moderação screens read (#604, map #459): the admins' queue in
// Operações, her Bloqueados and her own Perfil's notice in Meu gosto, and
// a Perfil as the one logged in (or nobody) sees it.

/** The open Denúncias; only an admin. */
export const readFlagsQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appFlagsQueue } = await import('#/platform/moderation')
    return appFlagsQueue()
  })

/** Her Bloqueados, and the notice of her own Perfil when an admin hid it. */
export const readMyModeration = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appBlocked, appProfile } = await import('#/platform/moderation')
    const { person } = context.owner
    const [blocked, profile] = await Promise.all([
      appBlocked(),
      appProfile(person, person),
    ])
    return { blocked, hidden: profile?.hidden ?? null }
  })

/** The Perfil at the handle, as whoever is logged in sees it; null when
 * she does not see it. */
export const readProfile = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appProfile } = await import('#/platform/moderation')
    return appProfile(data, context.owner?.person ?? null)
  })
