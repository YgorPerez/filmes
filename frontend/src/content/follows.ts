import { createServerFn } from '@tanstack/react-start'
import { within } from './form-fields'
import { ownerMiddleware, pathSlug } from './owner'
import { profilePageNumber } from './profile'

// Seguir (#599): the button on `/u/<handle>` and the lists of who follows
// a Perfil and whom it follows. Shared by the pages and the server, so
// nothing here imports the engine outside a handler.

/** What the button's POST says back, in `?seguir=`. */
const FOLLOW_NOTICES = ['seguindo', 'deixou', 'falha'] as const

export type FollowNotice = (typeof FOLLOW_NOTICES)[number]

/** `?seguir=` when it is one the page knows. */
export const followNotice = (value: unknown): FollowNotice | undefined =>
  within(FOLLOW_NOTICES)(value) ? value : undefined

/** Whether the logged-in Pessoa follows the Perfil; null without a button. */
export const readFollowState = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    handle: pathSlug((data as { handle?: unknown } | null)?.handle),
  }))
  .handler(async ({ context, data }) => {
    const { appFollowState } = await import('#/platform/follows')
    return appFollowState(data.handle, context.owner ?? null)
  })

/** A page of `/u/<handle>/seguidores` or `/seguindo`. */
export const readFollowList = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, side, page } = (data ?? {}) as {
      handle?: unknown
      side?: unknown
      page?: unknown
    }
    return {
      handle: pathSlug(handle),
      side:
        side === 'following' ? ('following' as const) : ('followers' as const),
      page: profilePageNumber(page),
    }
  })
  .handler(async ({ context, data }) => {
    const { appFollowListPage } = await import('#/platform/follows')
    return appFollowListPage(
      data.handle,
      context.owner?.person ?? null,
      data.side,
      data.page,
    )
  })
