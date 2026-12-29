import { ADMIN_REQUIRED, OWNER_REQUIRED } from './required'
import { CHOOSE_PROFILE } from './profile-reasons'
import type { GroupFace } from '#/platform/shared-browsers'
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
  const [{ currentProfile }, { ProfileRefused }, { serverEnv }] =
    await Promise.all([
      import('#/platform/owners'),
      import('#/platform/profile-session'),
      import('#/platform/server-env'),
    ])
  setResponseHeader('Cache-Control', 'private, no-store')
  const session = await currentProfile(getRequest())
  if (session.state === 'choose') throw new ProfileRefused(CHOOSE_PROFILE)
  if (session.state === 'none') return null
  const { person, borrowed } = session.actor
  // She opened the Finder: what changed on her connected services (#4197).
  if (!borrowed)
    void import('#/platform/service-pages').then((services) =>
      services.readServicesSoon(person),
    )
  const view = ownerView(session.actor)
  const { FILMES_CAST_RECEIVER: cast } = serverEnv()
  return view && cast ? { ...view, cast } : view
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
  /** On a Casa's browser (#3679): the Casa's own page of who watches. */
  casa?: string
  /** There too: the faces of the group that watches, hers among them. */
  group?: readonly GroupFace[]
  /** Her Avatar of the gallery, for the face in the bar (#3678). */
  avatar?: string
  theme?: ThemePreference
  failureNotice?: 'new' | 'shown'
  /** The id of Finder's Cast receiver (#4029): only on a site that has one. */
  cast?: string
}

/** The Dono's public fields, or null without one. */
export const ownerView = (
  owner: {
    name: string
    person: string
    admin: boolean
    email: string
    borrowed?: true
    casa?: string
    group?: readonly GroupFace[]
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
        ...(owner.casa && { casa: owner.casa }),
        ...(owner.group && { group: owner.group }),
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

/** The longest search kept. */
const MAX_QUERY = 60

/** `?pessoa=` of `/amigos`: the text, trimmed; '' for none. */
export const profileQueryText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_QUERY) : ''

// What the addresses of Amigos (#929), of a Perfil (#594) and of Seguir (#599) say. What their screens read is in
// `profile-reads.ts`: from here, it would all be in the entry of the site.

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

/** Where a page of a block starts: the `next` of the one before. */
export const blockBefore = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= 300
    ? value
    : undefined

/** What the button's POST says back, in `?seguir=`. */
const FOLLOW_NOTICES = ['seguindo', 'deixou', 'falha'] as const

export type FollowNotice = (typeof FOLLOW_NOTICES)[number]

/** `?seguir=` when it is one the page knows. */
export const followNotice = (value: unknown): FollowNotice | undefined =>
  within(FOLLOW_NOTICES)(value) ? value : undefined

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
