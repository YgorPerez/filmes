import { createServerFn } from '@tanstack/react-start'
import {
  ownerMiddleware,
  profileMiddleware,
  requireOwner,
  requireAdmin,
  pathSlug,
  profileQueryText,
  profilePageNumber,
  blockBefore,
} from './owner'

// What the Perfis, Amigos, Você and the Moderação screens read: out of `owner.ts`, which the entry of the site carries.
// Shared by the pages and the server, so nothing here imports the engine outside a handler.

/** What a text finds, or the suggestions without one. */
export const readPeopleSearch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(profileQueryText)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appProfileSearch } = await import('#/platform/lists')
    return appProfileSearch(context.owner.person, data)
  })

export const readFriendsLanding = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const data = (value ?? {}) as Record<string, unknown>
    return {
      feed: data.feed === true,
      writeups: data.writeups === true,
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const viewer = context.owner.person
    const { appProfileSearch, appFeedPage, appWriteupsPage } =
      await import('#/platform/lists')
    const [people, feed, writeups] = await Promise.all([
      appProfileSearch(viewer, ''),
      data.feed ? appFeedPage(viewer) : undefined,
      data.writeups ? appWriteupsPage(viewer) : undefined,
    ])
    return { people, feed, writeups }
  })

/** What a Perfil read takes: the handle and whether it asks for the follower's view. */
const profileRead = (data: unknown) => {
  const { handle, asFollower } = (data ?? {}) as {
    handle?: unknown
    asFollower?: unknown
  }
  return { handle: pathSlug(handle), asFollower: asFollower === true }
}

/** The view a read gets: the follower's only on her own Perfil, so no one
 * reads another's as anyone but himself. */
const viewOf = (
  data: { handle: string; asFollower: boolean },
  viewer: string | null,
) =>
  data.asFollower && viewer !== null && viewer === data.handle
    ? ('follower' as const)
    : ('self' as const)

/** What `/u/<handle>` shows, as the logged-in Pessoa (or nobody) sees it. */
export const readProfilePage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(profileRead)
  .handler(async ({ context, data }) => {
    const { appProfilePage } = await import('#/platform/lists')
    const viewer = context.owner?.person ?? null
    return appProfilePage(data.handle, viewer, viewOf(data, viewer))
  })

/** A watch's id: a fato_id, or the id of the Diário entry it was (#1744). */
const WATCH_ID = /^(?:[a-z_]+:[\w-]+|\d{4}-\d{2}-\d{2}-\d+)$/

/** A Feed block's id (#2960), `semana-<day>` or `import-<source>-<day>`, or an import day's. */
const WATCHES_ID = /^(?:[a-z]+\.r?|semana-|import-[a-z]+-)\d{4}-\d{2}-\d{2}$/

/** One watch of her Histórico, or a page of many (a Feed block, #2960; an import day, #1747), with its Curtidas and comments (#602, #1743), as the logged-in
 * Pessoa (or nobody) sees it. */
export const readHistoryWatchPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => {
    const { handle, id, before } = (data ?? {}) as Record<string, unknown>
    return {
      handle: pathSlug(handle),
      id:
        typeof id === 'string' && (WATCH_ID.test(id) || WATCHES_ID.test(id))
          ? id
          : null,
      before: blockBefore(before),
    }
  })
  .handler(async ({ context, data }) => {
    // No watch has an id like that.
    if (data.id === null) return 'unknown' as const
    const viewer = context.owner?.person ?? null
    if (WATCHES_ID.test(data.id)) {
      const { appWatchesPage } = await import('#/platform/lists')
      return appWatchesPage(data.handle, data.id, viewer, data.before)
    }
    // A watch, with its link preview as a visitor reads it (#2000).
    const { historyWatchWithPreview } = await import('#/platform/history-card')
    return historyWatchWithPreview(data.handle, data.id, viewer)
  })

export const readYou = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appYou } = await import('#/platform/lists')
    return appYou(context.owner)
  })

/** Meu gosto's switch: whether her Perfil is open; null without a Conta. */
export const readProfileSwitch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appProfileSwitch } = await import('#/platform/lists')
    return appProfileSwitch(context.owner)
  })

/** Whether the logged-in Pessoa follows the Perfil; null without a button. */
export const readFollowState = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => ({
    handle: pathSlug((data as { handle?: unknown } | null)?.handle),
  }))
  .handler(async ({ context, data }) => {
    const { appFollowState } = await import('#/platform/lists')
    return appFollowState(data.handle, context.owner ?? null)
  })

/** A page of `/u/<handle>/seguidores` or `/seguindo`. */
export const readFollowList = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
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
    const { appFollowListPage } = await import('#/platform/lists')
    return appFollowListPage(
      data.handle,
      context.owner?.person ?? null,
      data.side,
      data.page,
    )
  })

/** The open Denúncias; only an admin. */
export const readFlagsQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appFlagsQueue } = await import('#/platform/lists')
    return appFlagsQueue()
  })

/** Her Bloqueados, and the notice of her own Perfil when an admin hid it. */
export const readMyModeration = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appBlocked, appProfile } = await import('#/platform/lists')
    const { person } = context.owner
    const [blocked, profile] = await Promise.all([
      appBlocked(),
      appProfile(person, person),
    ])
    return { blocked, hidden: profile?.hidden ?? null }
  })
