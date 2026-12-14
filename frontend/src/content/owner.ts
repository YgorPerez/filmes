import { within } from './form-fields'
import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { isDiaryId, personSearch, restoreSearch, moderationSearch } from './person-action'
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
export const isNoteToken = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)

/** The request-scoped Owner: whoever is logged in, looked up again on each
 * request (`platform/auth.ts`). A server function that acts as the Dono
 * takes it from `context.owner` and refuses when it is null:
 *
 *   createServerFn().middleware([ownerMiddleware]).handler(({ context }) => …)
 *
 * The import is inside the handler, so the browser bundle never sees
 * `node:sqlite` nor filmes-dados. */
export const ownerMiddleware = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const { currentOwner } = await import('#/platform/owners')
  setResponseHeader('Cache-Control', 'private, no-store')
  return next({ context: { owner: await currentOwner(getRequest()) } })
})

/** What the pages may know of the Dono: the name, her Pessoa (Meu gosto),
 * whether admin, and the Google e-mail she entered with, which her account
 * menu shows her (#268). The session stays on the server. */
const readOwner = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(({ context }) => ownerView(context.owner))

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

/** `readOwner`'s answer: the Dono's public fields, or null without one. */
export const ownerView = (owner: { name: string; person: string; admin: boolean; email: string } | null) =>
  owner
    ? {
        name: owner.name,
        person: owner.person,
        admin: owner.admin,
        email: owner.email,
      }
    : null

/** A server function that acts as the Dono stops here without one: the
 * page gate does not protect a server function. */
export function requireOwner<O>(owner: O | null): asserts owner is O {
  if (owner === null) throw new Error('Dono required')
}

/** The slug a Dono page names in its path (a Pessoa, a Session): a
 * non-empty string, or the server function refuses the call. */
export function pathSlug(value: unknown): string {
  if (typeof value !== 'string' || value === '') throw new Error('slug required')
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
export function requireAdmin<O extends { admin: boolean }>(owner: O | null): asserts owner is O {
  requireOwner(owner)
  if (!owner.admin) throw new Error('admin required')
}

// Finding Perfis to follow (#929, map #919): the people search of `/feed` (`?pessoa=`, a GET form that works without
// the JavaScript) and the Perfis of the Pessoas she shared a Sessão or a Casa with. Shared by the page and the
// server, so nothing here imports the engine outside a handler.

/** The longest search kept. */
const MAX_QUERY = 60

/** `?pessoa=` of `/feed`: the text, trimmed; '' for none. */
export const profileQueryText = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, MAX_QUERY) : '')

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
    const [{ appProfileSearch }, { appFeedPage, appWatchedRows }, { appWriteupsPage }] = await Promise.all([
      import('#/platform/lists'),
      import('#/platform/lists'),
      import('#/platform/lists'),
    ])
    const [people, feed, watched, writeups] = await Promise.all([
      appProfileSearch(viewer, data.query),
      data.feed ? appFeedPage(viewer) : undefined,
      data.watched ? appWatchedRows(viewer) : undefined,
      data.writeups ? appWriteupsPage(viewer) : undefined,
    ])
    return { people, feed, watched, writeups }
  })

// The Perfil (#594): `/u/<handle>`, open to anyone, and Meu gosto's switch. Shared by the pages and the server, so
// nothing here imports the engine outside a handler.

/** What the switch's POST says back, in `?perfil=`. */
const PROFILE_NOTICES = ['aberto', 'fechado', 'mostra', 'esconde', 'falha'] as const

export type ProfileNotice = (typeof PROFILE_NOTICES)[number]

/** `?perfil=` when it is one the page knows. */
export const profileNotice = (value: unknown): ProfileNotice | undefined => (within(PROFILE_NOTICES)(value) ? value : undefined)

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
export const asFollowerSearch = (value: unknown): boolean => value === AS_FOLLOWER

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
const viewOf = (data: { handle: string; asFollower: boolean }, viewer: string | null) =>
  data.asFollower && viewer !== null && viewer === data.handle ? ('follower' as const) : ('self' as const)

/** What `/u/<handle>` shows, as the logged-in Pessoa (or nobody) sees it. */
export const readProfilePage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(profileRead)
  .handler(async ({ context, data }) => {
    const { appProfilePage } = await import('#/platform/lists')
    const viewer = context.owner?.person ?? null
    return appProfilePage(data.handle, viewer, data.page, viewOf(data, viewer))
  })

/** A page after the first of the Diário on `/u/<handle>` (#895), as the
 * logged-in Pessoa (or nobody) sees it. */
export const readProfileDiary = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(profileRead)
  .handler(async ({ context, data }) => {
    const { appProfileDiaryPage } = await import('#/platform/lists')
    const viewer = context.owner?.person ?? null
    return appProfileDiaryPage(data.handle, viewer, data.page, viewOf(data, viewer))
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
    const { appDiaryEntryPage } = await import('#/platform/lists')
    return appDiaryEntryPage(data.handle, data.id, context.owner?.person ?? null)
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
    const { appProfileWatchedPage } = await import('#/platform/lists')
    const page = await appProfileWatchedPage(data.handle, context.owner?.person ?? null, data.after)
    return page === 'unknown' ? null : page
  })

/** Meu gosto's switch: whether her Perfil is open; null without a Conta. */
export const readProfileSwitch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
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
export const followNotice = (value: unknown): FollowNotice | undefined => (within(FOLLOW_NOTICES)(value) ? value : undefined)

/** Whether the logged-in Pessoa follows the Perfil; null without a button. */
export const readFollowState = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    handle: pathSlug((data as { handle?: unknown } | null)?.handle),
  }))
  .handler(async ({ context, data }) => {
    const { appFollowState } = await import('#/platform/lists')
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
      side: side === 'following' ? ('following' as const) : ('followers' as const),
      page: profilePageNumber(page),
    }
  })
  .handler(async ({ context, data }) => {
    const { appFollowListPage } = await import('#/platform/lists')
    return appFollowListPage(data.handle, context.owner?.person ?? null, data.side, data.page)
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
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appBlocked, appProfile } = await import('#/platform/lists')
    const { person } = context.owner
    const [blocked, profile] = await Promise.all([appBlocked(), appProfile(person, person)])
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
