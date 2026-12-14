import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner, pathSlug, requireAdmin } from './owner'
import { isDiaryId } from './diary-form'
import { within } from './form-fields'
import { AS_FOLLOWER } from './paths'

// Finding Perfis to follow (#929, map #919): the people search of `/feed`
// (`?pessoa=`, a GET form that works without the JavaScript) and the
// Perfis of the Pessoas she shared a Sessão or a Casa with. Shared by the
// page and the server, so nothing here imports the engine outside a
// handler.

/** The longest search kept. */
const MAX_QUERY = 60

/** `?pessoa=` of `/feed`: the text, trimmed; '' for none. */
export const profileQueryText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_QUERY) : ''

// Only fetch missing first pages. A search must preserve scrolled lists.
export const readFriendsLanding = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const data = (value ?? {}) as Record<string, unknown>
    return {
      query: profileQueryText(data.query),
      feed: data.feed === true,
      watched: data.watched === true,
      writeups: data.writeups === true,
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const viewer = context.owner.person
    const [
      { appProfileSearch },
      { appFeedPage, appWatchedRows },
      { appWriteupsPage },
    ] = await Promise.all([
      import('#/platform/profile'),
      import('#/platform/feed'),
      import('#/platform/feed'),
    ])
    const [people, feed, watched, writeups] = await Promise.all([
      appProfileSearch(viewer, data.query),
      data.feed ? appFeedPage(viewer) : undefined,
      data.watched ? appWatchedRows(viewer) : undefined,
      data.writeups ? appWriteupsPage(viewer) : undefined,
    ])
    return { people, feed, watched, writeups }
  })

// The Perfil (#594): `/u/<handle>`, open to anyone, and Meu gosto's switch.
// Shared by the pages and the server, so nothing here imports the engine
// outside a handler.

/** What the switch's POST says back, in `?perfil=`. */
const PROFILE_NOTICES = [
  'aberto',
  'fechado',
  'mostra',
  'esconde',
  'falha',
] as const

export type ProfileNotice = (typeof PROFILE_NOTICES)[number]

/** `?perfil=` when it is one the page knows. */
export const profileNotice = (value: unknown): ProfileNotice | undefined =>
  within(PROFILE_NOTICES)(value) ? value : undefined

/** A page number a server function takes: a whole number from 1, else
 * the first. */
export const profilePageNumber = (value: unknown): number => {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 ? page : 1
}

/** The Perfil's page asks the search engines to keep it out. */
export const PROFILE_HEADERS = { 'X-Robots-Tag': 'noindex' }

/** Whether `?como=` asks for the follower's view of her own Perfil
 * (#1683, map #1676). */
export const asFollowerSearch = (value: unknown): boolean =>
  value === AS_FOLLOWER

/** What a Perfil read takes: the handle, the page and whether it asks for
 * the follower's view. */
const profileRead = (data: unknown) => {
  const { handle, page, asFollower } = (data ?? {}) as {
    handle?: unknown
    page?: unknown
    asFollower?: unknown
  }
  return {
    handle: pathSlug(handle),
    page: profilePageNumber(page),
    asFollower: asFollower === true,
  }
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
  .middleware([ownerMiddleware])
  .validator(profileRead)
  .handler(async ({ context, data }) => {
    const { appProfilePage } = await import('#/platform/profile')
    const viewer = context.owner?.person ?? null
    return appProfilePage(data.handle, viewer, data.page, viewOf(data, viewer))
  })

/** A page after the first of the Diário on `/u/<handle>` (#895), as the
 * logged-in Pessoa (or nobody) sees it. */
export const readProfileDiary = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(profileRead)
  .handler(async ({ context, data }) => {
    const { appProfileDiaryPage } = await import('#/platform/profile')
    const viewer = context.owner?.person ?? null
    return appProfileDiaryPage(
      data.handle,
      viewer,
      data.page,
      viewOf(data, viewer),
    )
  })

/** One entry of her Diário with its Curtidas and comments (#602), as the
 * logged-in Pessoa (or nobody) sees it. */
export const readDiaryEntryPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, id } = (data ?? {}) as { handle?: unknown; id?: unknown }
    return { handle: pathSlug(handle), id: isDiaryId(id) ? id : null }
  })
  .handler(async ({ context, data }) => {
    // No entry has an id like that.
    if (data.id === null) return 'unknown' as const
    const { appDiaryEntryPage } = await import('#/platform/profile')
    return appDiaryEntryPage(
      data.handle,
      data.id,
      context.owner?.person ?? null,
    )
  })

/** A page of the Perfil's "Já viu" (#1681) after `after`, the cursor the
 * page before gave, as the logged-in Pessoa (or nobody) sees it. The
 * follower's view of her own Perfil reads the same: no private entry is in
 * it. */
export const readProfileWatched = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, after } = (data ?? {}) as {
      handle?: unknown
      after?: unknown
    }
    return {
      handle: pathSlug(handle),
      after: typeof after === 'string' && after !== '' ? after : undefined,
    }
  })
  .handler(async ({ context, data }) => {
    const { appProfileWatchedPage } = await import('#/platform/profile')
    const page = await appProfileWatchedPage(
      data.handle,
      context.owner?.person ?? null,
      data.after,
    )
    return page === 'unknown' ? null : page
  })

/** Meu gosto's switch: whether her Perfil is open; null without a Conta. */
export const readProfileSwitch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appProfileSwitch } = await import('#/platform/profile')
    return appProfileSwitch(context.owner)
  })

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
    const { appFollowState } = await import('#/platform/profile')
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
    const { appFollowListPage } = await import('#/platform/profile')
    return appFollowListPage(
      data.handle,
      context.owner?.person ?? null,
      data.side,
      data.page,
    )
  })

// What the Moderação screens read (#604, map #459): the admins' queue in
// Operações, her Bloqueados and her own Perfil's notice in Meu gosto.

/** The open Denúncias; only an admin. */
export const readFlagsQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireAdmin(context.owner)
    const { appFlagsQueue } = await import('#/platform/profile')
    return appFlagsQueue()
  })

/** Her Bloqueados, and the notice of her own Perfil when an admin hid it. */
export const readMyModeration = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appBlocked, appProfile } = await import('#/platform/profile')
    const { person } = context.owner
    const [blocked, profile] = await Promise.all([
      appBlocked(),
      appProfile(person, person),
    ])
    return { blocked, hidden: profile?.hidden ?? null }
  })
