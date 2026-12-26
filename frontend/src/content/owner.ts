import { ADMIN_REQUIRED, OWNER_REQUIRED } from './required'
import { CHOOSE_PROFILE } from './profile-reasons'
import type { ThemePreference } from '@filmes/finder/viewer-theme'
import { within } from './form-fields'
import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { personSearch } from './person-search'
import { restoreSearch } from './taste-search'
import { moderationSearch } from './moderation-search'
import { AS_FOLLOWER, claimedSearch } from './paths'
import { isProgramAnswer } from './gallery-search'

// What the Cartaz's reply route says back to the Session's page, in its
// query: what happened (`feito`), why not (`erro`), and the note of the
// warnings and the acrescentar (`nota`). Client-safe.

/** `aberta`: the form opened the Session; `regerada`: a reply took films
 * off or brought an acrescentar, and the Recomendação was redone;
 * `anotada`: only stars and comments, kept in the Session;
 * `perguntas-gravadas` and `perguntas-descartadas`: the Dono's decision on
 * a Presente's Perguntas par a par (#181); `contada`: the Feedback was
 * recorded and the Sessão closed; `corrigida`: a told Sessão's Feedback
 * was replaced (#344); `hoje`: a Dono confirmed tonight's film (#398);
 * `ja-contada`: her Contar came after another Dono's and was refused, and
 * the Cartaz says who told it (#1287); `reaberta`: a Dono undid tonight's
 * film, and the Votos are open again (#1511). */
const SESSION_NOTICES = [
  'aberta',
  'regerada',
  'anotada',
  'perguntas-gravadas',
  'perguntas-descartadas',
  'contada',
  'corrigida',
  'hoje',
  'ja-contada',
  'reaberta',
] as const
export type SessionNotice = (typeof SESSION_NOTICES)[number]
export const isSessionNotice = within(SESSION_NOTICES)

const REPLY_REFUSALS = [
  'nada',
  // The acrescentar has words the reading did not take (`palavra`, one
  // per run): nothing was recorded until the Dono sends it as it is.
  'leitura',
  'texto',
  'fechada',
  'regerar',
  // Hoje é este (#398): the film is no longer on the list, or whoever
  // confirms is no Dono among the Presentes.
  'hoje',
  'hoje-presente',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type ReplyRefusal = (typeof REPLY_REFUSALS)[number]
export const isReplyRefusal = within(REPLY_REFUSALS)

/** A note's token: what `rememberNote` gave. */
export const isNoteToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,64}$/.test(value)

/** The request-scoped Owner: whoever is logged in, looked up again on each
 * request (`platform/auth.ts`). A server function that acts as the Dono
 * takes it from `context.owner` and refuses when it is null:
 *
 *   createServerFn().middleware([ownerMiddleware]).handler(({ context }) => …)
 *
 * Strict (#3676): in a profile someone else opened, the call fails. An
 * ordinary page or write takes `profileMiddleware` instead.
 *
 * The import is inside the handler, so the browser bundle never sees
 * `node:sqlite` nor filmes-dados. */
export const ownerMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    const { currentOwner } = await import('#/platform/owners')
    setResponseHeader('Cache-Control', 'private, no-store')
    return next({ context: { owner: await currentOwner(getRequest()) } })
  },
)

/** As `ownerMiddleware`, for an ordinary page or write (#3676): `owner` is the
 * Pessoa whose profile is in use, also when someone else opened it. Never for
 * what takes her own sign-in (`platform/access-inventory.test.ts`). A child's
 * answers come without what is over her limit (#3677). */
export const profileMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next, data }) => {
    const { currentActor, withinProfile } = await import('#/platform/owners')
    setResponseHeader('Cache-Control', 'private, no-store')
    const owner = await currentActor(getRequest())
    if (!owner?.borrowed) return next({ context: { owner } })
    let done: Awaited<ReturnType<typeof next<{ owner: typeof owner }>>>
    const result = await withinProfile(owner, data, async () => {
      done = await next({ context: { owner } })
      return (done as { result?: unknown }).result
    })
    return { ...done!, result }
  },
)

/** What the pages may know of the profile in use: the name, her Pessoa (Meu
 * gosto), whether admin, and the Google e-mail she entered with, which her
 * account menu shows her (#268) and nobody else (#3677). The session stays on
 * the server. Whatever page asks: this is how it learns that the profile
 * changed. */
const readOwner = createServerFn({ method: 'GET' }).handler(async () => {
  const [{ currentProfile }, { ProfileRefused }] = await Promise.all([
    import('#/platform/owners'),
    import('#/platform/profile-session'),
  ])
  setResponseHeader('Cache-Control', 'private, no-store')
  const session = await currentProfile(getRequest())
  if (session.state === 'choose') throw new ProfileRefused(CHOOSE_PROFILE)
  return ownerView(session.state === 'none' ? null : session.actor)
})

/** Who is logged in, in the router's TanStack Query client (#995): the
 * server reads it for the page it renders and hands it over with the page;
 * in the browser each navigation takes it from there at once instead of
 * waiting for the server, and reads it again behind the page when it is
 * older than `staleTime`. A post drops it (`useMutationSubmit`), since it may
 * have changed the name; logging in or out loads a whole page. */
export const ownerQuery = {
  queryKey: ['owner'] as const,
  queryFn: () => readOwner(),
  staleTime: 5 * 60_000,
  revalidateIfStale: true,
}

/** `readOwner`'s answer. */
type OwnerView = {
  name: string
  person: string
  admin: boolean
  /** Hers alone: absent when someone else opened her profile (`borrowed`). */
  email?: string
  borrowed?: true
  /** Her Avatar of the gallery, for the face in the bar (#3678). */
  avatar?: string
  theme?: ThemePreference
  failureNotice?: 'new' | 'shown'
}

/** The Dono's public fields, or null without one. */
export const ownerView = (
  owner: {
    name: string
    person: string
    admin: boolean
    email: string
    borrowed?: true
    avatar?: string
    theme?: ThemePreference
    failureNotice?: 'new' | 'shown'
  } | null,
): OwnerView | null =>
  owner
    ? {
        name: owner.name,
        person: owner.person,
        admin: owner.admin,
        ...(owner.borrowed ? { borrowed: true } : { email: owner.email }),
        ...(owner.avatar && { avatar: owner.avatar }),
        ...(owner.theme && { theme: owner.theme }),
        // The strip about the Relatórios de falha (#2925).
        ...(owner.failureNotice && { failureNotice: owner.failureNotice }),
      }
    : null

/** A server function that acts as the Dono stops here without one: the
 * page gate does not protect a server function. */
export function requireOwner<O>(owner: O | null): asserts owner is O {
  if (owner === null) throw new Error(OWNER_REQUIRED)
}

/** The slug a Dono page names in its path (a Pessoa, a Session): a
 * non-empty string, or the server function refuses the call. */
export function pathSlug(value: unknown): string {
  if (typeof value !== 'string' || value === '')
    throw new Error('slug required')
  return value
}

/** The token of the note a Dono page names (`?nota=`): the server
 * function refuses anything else. */
export function noteToken(value: unknown): string {
  if (!isNoteToken(value)) throw new Error('note token required')
  return value
}

/** As `requireOwner`, for the admin screens: a Dono without `admin: true`
 * is refused too. */
export function requireAdmin<O extends { admin: boolean }>(
  owner: O | null,
): asserts owner is O {
  requireOwner(owner)
  if (!owner.admin) throw new Error(ADMIN_REQUIRED)
}

// Adicionar amigos (#929, #3200): the people search of Amigos (`?pessoa=`, a GET form that works without the
// JavaScript) and the Perfis of the Pessoas she shared a Sessão or a Casa with. Shared by the page and the server, so
// nothing here imports the engine outside a handler.

/** The longest search kept. */
const MAX_QUERY = 60

/** `?pessoa=` of `/amigos`: the text, trimmed; '' for none. */
export const profileQueryText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_QUERY) : ''

/** What a text finds, or the suggestions without one. */
export const readPeopleSearch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(profileQueryText)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appProfileSearch } = await import('#/platform/lists')
    return appProfileSearch(context.owner.person, data)
  })

// Only fetch missing first pages: a visit must preserve scrolled lists.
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

// The Perfil (#594): `/u/<handle>`, open to anyone, and Meu gosto's switch. Shared by the pages and the server, so
// nothing here imports the engine outside a handler.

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

/** Where a page of a block starts: the `next` of the one before. */
export const blockBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= 300
    ? value
    : undefined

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

// Seguir (#599): the button on `/u/<handle>` and the lists of who follows a Perfil and whom it follows. Shared by the
// pages and the server, so nothing here imports the engine outside a handler.

/** What the button's POST says back, in `?seguir=`. */
const FOLLOW_NOTICES = ['seguindo', 'deixou', 'falha'] as const

export type FollowNotice = (typeof FOLLOW_NOTICES)[number]

/** `?seguir=` when it is one the page knows. */
export const followNotice = (value: unknown): FollowNotice | undefined =>
  within(FOLLOW_NOTICES)(value) ? value : undefined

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

// What the Moderação screens read (#604, map #459): the admins' queue in Operações, her Bloqueados and her own
// Perfil's notice in Meu gosto.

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

/** The query every part of Meu gosto reads: what the last form did, her
 * shows' marking, her Moderação, her Perfil's switch, her Programas, the
 * restore and the claim. */
export const myTasteSearch = (search: Record<string, unknown>) => ({
  ...personSearch(search),
  ...moderationSearch(search),
  perfil: profileNotice(search.perfil),
  // What her "Programas" did (#635).
  programa: isProgramAnswer(search.programa) ? search.programa : undefined,
  ...restoreSearch(search),
  ...claimedSearch(search),
})

export type MyTasteSearch = ReturnType<typeof myTasteSearch>
