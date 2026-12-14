import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import { within } from './form-fields'
import { AS_FOLLOWER } from './paths'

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

/** What a Perfil read takes: the handle and whether it asks for the
 * follower's view. */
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
  .middleware([ownerMiddleware])
  .validator(profileRead)
  .handler(async ({ context, data }) => {
    const { appProfilePage } = await import('#/platform/profile')
    const viewer = context.owner?.person ?? null
    return appProfilePage(data.handle, viewer, viewOf(data, viewer))
  })

/** A watch's id: a fato_id, or the id of the Diário entry it was
 * (#1744); or an import day's, `<kind>.<day>` (#1747). */
const WATCH_ID = /^(?:[a-z_]+:[\w-]+|\d{4}-\d{2}-\d{2}-\d+)$/
const DAY_ID = /^[a-z]+\.r?\d{4}-\d{2}-\d{2}$/

/** One watch of her Histórico, or one import day (#1747), with its
 * Curtidas and comments (#602, #1743), as the logged-in Pessoa (or nobody)
 * sees it. */
export const readHistoryWatchPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, id } = (data ?? {}) as { handle?: unknown; id?: unknown }
    return {
      handle: pathSlug(handle),
      id:
        typeof id === 'string' && (WATCH_ID.test(id) || DAY_ID.test(id))
          ? id
          : null,
    }
  })
  .handler(async ({ context, data }) => {
    // No watch has an id like that.
    if (data.id === null) return 'unknown' as const
    const { appHistoryDayPage, appHistoryWatchPage } =
      await import('#/platform/profile')
    const viewer = context.owner?.person ?? null
    return DAY_ID.test(data.id)
      ? appHistoryDayPage(data.handle, data.id, viewer)
      : appHistoryWatchPage(data.handle, data.id, viewer)
  })

/** Meu gosto's switch: whether her Perfil is open; null without a Conta. */
export const readProfileSwitch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appProfileSwitch } = await import('#/platform/profile')
    return appProfileSwitch(context.owner)
  })
