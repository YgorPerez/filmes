import {
  followSuggestions,
  searchProfiles,
  type Engine,
  type FollowSuggestion,
  type Outcome,
  type ProfileMatch,
  followers,
  following,
  publicProfile,
  unfollow,
  follow,
  type FollowList,
  type PublicProfile,
  blocking,
  dismissFlag,
  flag,
  flagQueue,
  hide,
  profileHide,
  block,
  unblock,
  type BlockedPerson,
  type ErrorOutput,
  type FlagView,
  DIARY_PAGE_SIZE,
  diaryEntry,
  diaryList,
  filmCovers,
  listsOf,
  profileWatched,
  setProfilePublic,
  setShowWatched,
  socialCounts,
  type DiaryEntryJson,
  type DiaryList,
  type FavoriteJson,
  type FilmListJson,
  type ViewAs,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type {
  FollowCommand,
  ModerationActionCommand,
  ProfileSwitchCommand,
  ShowWatchedCommand,
} from '#/content/social-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
import type { FollowNotice, ProfileNotice } from '#/content/profile'
import type { Owner } from './owners'
import {
  BLOCKED_PATH,
  FLAG_REASON_LABELS,
  moderationBack,
  parseModeration,
  type ModerationAction,
  type ModerationNotice,
  type ModerationRefusal,
} from '#/content/moderation-form'
import { ACCOUNT_PAGE } from '#/content/my-taste-tabs'
import { watchedCards, type WatchedCard } from './feed'

// The people search of `/feed` (#929, map #919): the public Perfis whose
// name or handle has the text (`searchProfiles`) and the ones of the
// Pessoas she shared a Sessão or a Casa with (`followSuggestions`). The
// engine already passed both through the Visibilidade. Server only.

type ProfileSearchPage = {
  /** The text searched; '' for none. */
  query: string
  /** What it found; empty without a text. */
  results: readonly ProfileMatch[]
  suggestions: readonly FollowSuggestion[]
}

/** What a read gave; empty when there was none or it failed. */
function listOf<T>(outcome: Outcome<readonly T[]> | null): readonly T[] {
  if (outcome === null) return []
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return []
  }
  return outcome.output
}

/** The search and the suggestions for `viewer`; a part the engine could
 * not read comes out empty. */
async function profileSearch(
  engine: Engine,
  viewer: string,
  query: string,
): Promise<ProfileSearchPage> {
  const options = { owner: viewer }
  const [found, suggested] = await Promise.all([
    query === ''
      ? null
      : engine.run(searchProfiles({ viewer, query }), options),
    engine.run(followSuggestions({ viewer }), options),
  ])
  return {
    query,
    results: listOf(found),
    suggestions: listOf(suggested),
  }
}

/** The search for the app. */
export const appProfileSearch = (viewer: string, query: string) =>
  profileSearch(appEngine(), viewer, query)

// Seguir on the Perfil (#599, map #459): whether the logged-in Pessoa
// follows the one at `/u/<handle>`, the button's POST (`follow`,
// `unfollow`, #597) and the pages of who follows a Perfil and whom it
// follows. What the engine gives went through the Visibilidade: a closed
// Perfil, a Pessoa without her own Conta and an unknown handle are the
// same 404. Server only.

/** Whether `owner` follows the Perfil at `handle`; null where the button
 * has no place: no one logged in, her own Perfil, or a Pessoa who cannot
 * follow (no Conta of her own). */
async function followState(
  engine: Engine,
  handle: string,
  owner: Owner | null,
): Promise<{ following: boolean } | null> {
  if (owner === null || owner.person === handle) return null
  // Her own list, a page of 50 at a time, until the Perfil shows up.
  for (let page = 1; ; page++) {
    const list = await engine.run(
      following({ handle: owner.person, viewer: owner.person, page }),
      { owner: owner.person },
    )
    if (list.exitCode !== 0) {
      if (list.output.error.code !== 'not_found') logEngineError(list)
      return null
    }
    if (list.output.people.some((p) => p.handle === handle))
      return { following: true }
    if (!list.output.more) return { following: false }
  }
}

const back = (handle: string, notice: FollowNotice) =>
  destination(`/u/${encodeURIComponent(handle)}?seguir=${notice}`)

/** The button's POST: `acao=seguir` follows the Perfil at `handle`,
 * `acao=deixar` stops. */
async function followAction(
  request: FollowCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
  handle: string,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const action = request.data.action
  if (action !== 'seguir' && action !== 'deixar') return back(handle, 'falha')
  const input = {
    handle,
    author: { name: poster.name, email: poster.email },
  }
  const outcome = await engine.run(
    action === 'seguir' ? follow(input) : unfollow(input),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code !== 'invalid_usage') logEngineError(outcome)
    return back(handle, 'falha')
  }
  return back(handle, action === 'seguir' ? 'seguindo' : 'deixou')
}

/** The button's route for the app. */
export const serveFollow = async (request: FollowCommand, handle: string) => {
  const { owner, origin } = await identity(request.http)
  return followAction(request, owner, appEngine(), origin, handle)
}

export type FollowSide = 'followers' | 'following'

/** `/u/<handle>/seguidores` or `/seguindo`: whose list it is and a page. */
export type FollowListPage = { profile: PublicProfile; list: FollowList }

/** A page of who follows the Perfil at `handle` (`followers`) or whom it
 * follows (`following`), as `viewer` sees it; `'unknown'` where she has no
 * Perfil for him, null when the engine cannot run. */
async function followListPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  side: FollowSide,
  page: number,
): Promise<FollowListPage | 'unknown' | null> {
  const profile = await engine.run(publicProfile({ handle, viewer }))
  if (profile.exitCode !== 0) {
    if (profile.output.error.code === 'not_found') return 'unknown'
    logEngineError(profile)
    return null
  }
  const read = side === 'followers' ? followers : following
  const list = await engine.run(read({ handle, viewer, page }))
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return { profile: profile.output, list: list.output }
}

/** The follow button of `/u/<handle>` for the app. */
export const appFollowState = (handle: string, owner: Owner | null) =>
  followState(appEngine(), handle, owner)

/** The follow lists for the app. */
export const appFollowListPage = (
  handle: string,
  viewer: string | null,
  side: FollowSide,
  page: number,
) => followListPage(appEngine(), handle, viewer, side, page)

// Moderação on the app (#604, map #459, the engine's #603): the forms of
// `/moderacao/acao` (a Denúncia and a Bloqueio from a Perfil, Desbloquear
// in Meu gosto, and the admins' Ocultar, Manter and Ocultar perfil in
// Operações), the admins' queue, her Bloqueados and a Perfil as the
// logged-in Pessoa sees it, with the notice of an Oculto. Every call runs
// as the request's Conta (`engine.ts`). Server only.

/** What Moderação needs of the logged-in Dono: her Pessoa, and whether
 * admin. */
export type Moderator = { person: string; admin: boolean }

type Done = Outcome<unknown>

/** What the screens need from the engine. */
export interface Moderation {
  flag(
    target: string,
    reason: FlagView['reason'],
    text: string | undefined,
  ): Promise<Done>
  block(handle: string): Promise<Done>
  unblock(handle: string): Promise<Done>
  queue(): Promise<Outcome<readonly FlagView[]>>
  dismiss(id: string): Promise<Done>
  hide(target: string, reason: string): Promise<Done>
  profileHide(handle: string, reason: string): Promise<Done>
  blocking(): Promise<Outcome<readonly BlockedPerson[]>>
  profile(
    handle: string,
    viewer: string | null,
  ): Promise<Outcome<PublicProfile>>
}

export function moderationFromEngine(engine: Engine): Moderation {
  return {
    flag: (target, reason, text) =>
      engine.run(flag({ target, reason, ...(text && { text }) })),
    block: (handle) => engine.run(block({ handle })),
    unblock: (handle) => engine.run(unblock({ handle })),
    queue: () => engine.run(flagQueue({})),
    dismiss: (id) => engine.run(dismissFlag({ id })),
    hide: (target, reason) => engine.run(hide({ target, reason })),
    profileHide: (handle, reason) =>
      engine.run(profileHide({ handle, reason })),
    blocking: () => engine.run(blocking),
    profile: (handle, viewer) => engine.run(publicProfile({ handle, viewer })),
  }
}

/** The output, or null when the engine failed (to the log). */
const outputOf = <A>(outcome: Outcome<A>): A | null => {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** The admins' queue: the open Denúncias, oldest first; null for anyone
 * else, or when the engine cannot answer. */
export async function flagsQueuePage(
  moderation: Moderation,
): Promise<readonly FlagView[] | null> {
  const outcome = await moderation.queue()
  if (outcome.exitCode !== 0 && outcome.output.error.reason === 'not_admin')
    return null
  return outputOf(outcome)
}

/** Her Bloqueados, by name; null when the engine cannot answer. */
const blockedPage = async (moderation: Moderation) =>
  outputOf(await moderation.blocking())

/** The Perfil at `handle` as `viewer` sees it; null when she does not see
 * it (closed, hidden, blocked, unknown) or the engine cannot answer. */
async function moderatedProfilePage(
  moderation: Moderation,
  handle: string,
  viewer: string | null,
): Promise<PublicProfile | null> {
  const outcome = await moderation.profile(handle, viewer)
  if (outcome.exitCode !== 0 && outcome.output.error.code === 'not_found')
    return null
  return outputOf(outcome)
}

/** Why the engine refused, as the page says it. */
function refusalOf(outcome: { output: ErrorOutput }): ModerationRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'not_found') return 'sumiu'
  if (reason === 'text_required' || reason === 'text_too_long') return 'texto'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Where a block or an unblock lands: her Bloqueados, since the Perfil she
 * blocked is gone for her. */
const BLOCKED = BLOCKED_PATH

type Answer = { to: string; notice: ModerationNotice; hash?: string }

/** Runs an admin's answer to the Denúncia `id`: Ocultar hides its target,
 * Ocultar perfil also the whole Perfil of whose it is, Manter dismisses
 * it. The reason of the Denúncia is the notice its author sees. */
async function decide(
  moderation: Moderation,
  action: Extract<ModerationAction, { id: string }>,
): Promise<Done | 'gone'> {
  if (action.kind === 'dismiss') return moderation.dismiss(action.id)
  const queue = await moderation.queue()
  if (queue.exitCode !== 0) return queue
  const found = queue.output.find((f) => f.id === action.id)
  if (found === undefined) return 'gone'
  const reason = FLAG_REASON_LABELS[found.reason]
  const hidden = await moderation.hide(found.target, reason)
  if (action.kind === 'hide' || hidden.exitCode !== 0) return hidden
  return moderation.profileHide(found.owner, reason)
}

const NOTICES: Readonly<Record<ModerationAction['kind'], ModerationNotice>> = {
  flag: 'denunciado',
  block: 'bloqueado',
  unblock: 'desbloqueado',
  hide: 'ocultado',
  dismiss: 'mantido',
  'profile-hide': 'perfil-ocultado',
  'hide-target': 'item-ocultado',
}

async function run(
  moderation: Moderation,
  action: ModerationAction,
): Promise<Done | 'gone'> {
  switch (action.kind) {
    case 'flag':
      return moderation.flag(action.target, action.reason, action.text)
    case 'block':
      return moderation.block(action.handle)
    case 'unblock':
      return moderation.unblock(action.handle)
    case 'hide-target':
      return moderation.hide(action.target, FLAG_REASON_LABELS[action.reason])
    default:
      return decide(moderation, action)
  }
}

/** `POST /moderacao/acao`: one Moderação form, and back to its page with
 * what it did. Only a Dono, from a form of this site; the admins' answers
 * only an admin. */
export async function moderationAction(
  request: ModerationActionCommand,
  owner: Moderator | null,
  moderation: Moderation,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const action = parseModeration(form)
  const back = moderationBack(form)
  if (action === undefined) return destination(`${back}?moderacao-erro=pedido`)
  if (('id' in action || action.kind === 'hide-target') && !poster.admin)
    return rejected('Só para admin', 403)
  const answer: Answer =
    action.kind === 'block' || action.kind === 'unblock'
      ? { to: BLOCKED, notice: NOTICES[action.kind] }
      : {
          to: back,
          notice: NOTICES[action.kind],
          // A comment's page lands back at its comments.
          ...('target' in action &&
            action.target.startsWith('comment:') && { hash: '#comentarios' }),
        }
  const done = await run(moderation, action)
  if (done === 'gone') return destination(`${back}?moderacao-erro=sumiu`)
  if (done.exitCode !== 0)
    return destination(`${back}?moderacao-erro=${refusalOf(done)}`)
  return destination(
    `${answer.to}?moderacao=${answer.notice}${answer.hash ?? ''}`,
  )
}

// --- the app's -----------------------------------------------------------------

const appModeration = () => moderationFromEngine(appEngine())

/** The form's route for the app: the logged-in Dono, the process's engine. */
export const serveModerationAction = async (
  request: ModerationActionCommand,
) => {
  const { owner, origin } = await identity(request.http)
  return moderationAction(request, owner, appModeration(), origin)
}

/** The admins' queue for the app. */
export const appFlagsQueue = () => flagsQueuePage(appModeration())

/** Her Bloqueados for the app. */
export const appBlocked = () => blockedPage(appModeration())

/** A Perfil for the app, as `viewer` sees it. */
export const appProfile = (handle: string, viewer: string | null) =>
  moderatedProfilePage(appModeration(), handle, viewer)

// The Perfil (#594, map #459): what `/u/<handle>` shows anyone, through
// the Visibilidade of the engine (`publicProfile`, `diaryList`), and the
// switch on Meu gosto that opens or closes hers (`setProfilePublic`). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Server only.

/** Her Perfil as `viewer` sees it; `'unknown'` where she has none for him,
 * null when the engine cannot run (logged). */
async function profileOf(
  engine: Engine,
  handle: string,
  viewer: string | null,
  as: ViewAs = 'self',
): Promise<PublicProfile | 'unknown' | null> {
  const profile = await engine.run(publicProfile({ handle, viewer, as }))
  if (profile.exitCode === 0) return profile.output
  if (profile.output.error.code === 'not_found') return 'unknown'
  logEngineError(profile)
  return null
}

/** What `/u/<handle>` shows: the Perfil, a page of the Diário, with how
 * many pages there are, and her Listas (#596). */
export type ProfilePage = {
  profile: PublicProfile
  diary: DiaryList & {
    pages: number
    /** The Curtidas and comments of each public entry on the page, by id
     * (#602). */
    counts: Readonly<Record<string, EntryCounts>>
  }
  lists: readonly FilmListJson[]
  /** Her Favoritos (#1174), each with its poster. */
  favorites: readonly ProfileFavorite[]
  /** Only on her own Perfil seen as a follower (#1683): `open`, or
   * `closed` when no one else sees it (closed or Oculto), and then the
   * page holds her name and nothing of hers. */
  asFollower?: 'open' | 'closed'
}

/** A Favorito on the Perfil: the film and its poster, null where TMDB has
 * none. */
export type ProfileFavorite = FavoriteJson & { readonly poster: string | null }

/** Her Favoritos with their posters; without them when TMDB fails. */
async function favoritesOf(
  engine: Engine,
  favorites: readonly FavoriteJson[],
): Promise<ProfileFavorite[]> {
  if (favorites.length === 0) return []
  const covers = await engine.run(
    filmCovers({ films: favorites.map((f) => f.film) }),
  )
  const posters = covers.exitCode === 0 ? covers.output : {}
  return favorites.map((f) => ({ ...f, poster: posters[f.film] ?? null }))
}

/** How many Curtidas and comments an entry has, as the viewer sees them. */
export type EntryCounts = { readonly hearts: number; readonly comments: number }

/** The counts of the page's public entries; none when the engine cannot
 * give them (logged), as the page still shows the entries. */
async function countsOf(
  engine: Engine,
  entries: readonly DiaryEntryJson[],
  viewer: string | null,
): Promise<Record<string, EntryCounts>> {
  const ids = entries.filter((e) => e.visibility === 'public').map((e) => e.id)
  if (ids.length === 0) return {}
  const outcome = await engine.run(
    socialCounts({ targets: ids.map((id) => `diary:${id}`), viewer }),
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return {}
  }
  return Object.fromEntries(
    outcome.output.map((c) => [
      c.target.slice('diary:'.length),
      { hearts: c.hearts, comments: c.comments },
    ]),
  )
}

/** A page of her Diário as `viewer` sees it, with how many pages there
 * are and the counts of each public entry (#895: the pages after the
 * first, as the Perfil scrolls). */
export type ProfileDiaryPage = { diary: ProfilePage['diary'] }

/** Her Diário's page as `diaryList` gave it, with how many pages there
 * are and the counts of its public entries; null when the engine could not
 * read it (logged). */
async function diaryOf(
  engine: Engine,
  diary: Outcome<DiaryList>,
  viewer: string | null,
  pageSize: number,
): Promise<ProfilePage['diary'] | null> {
  if (diary.exitCode !== 0) {
    logEngineError(diary)
    return null
  }
  return {
    ...diary.output,
    pages: Math.max(1, Math.ceil(diary.output.total / pageSize)),
    counts: await countsOf(engine, diary.output.entries, viewer),
  }
}

/** The Perfil at `handle` as `viewer` sees it; `'unknown'` where she has
 * none for him, null when the engine cannot run. With `as: 'follower'`
 * (#1683), her own Perfil as one of her followers sees it: when they see
 * none, the page says so with her name and nothing of hers. */
async function profilePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  page: number,
  pageSize = DIARY_PAGE_SIZE,
  as: ViewAs = 'self',
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer, as)
  if (as === 'follower' && profile === 'unknown')
    return closedToFollowers(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const [read, lists, favorites] = await Promise.all([
    engine.run(diaryList({ handle, viewer, as, page, pageSize })),
    engine.run(listsOf({ handle, viewer, as })),
    favoritesOf(engine, profile.favorites),
  ])
  if (read.exitCode !== 0) {
    logEngineError(read)
    return null
  }
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  const diary = await diaryOf(engine, read, viewer, pageSize)
  return diary === null
    ? null
    : {
        profile,
        diary,
        lists: lists.output.lists,
        favorites,
        ...(as === 'follower' && { asFollower: 'open' as const }),
      }
}

/** Her own Perfil that no follower sees (closed, or Oculto): her name and
 * nothing of hers; `'unknown'` when she has none even to herself. */
async function closedToFollowers(
  engine: Engine,
  handle: string,
  viewer: string | null,
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  return {
    profile: {
      ...profile,
      counts: { diary: 0, lists: 0, followers: 0, following: 0, watched: 0 },
      favorites: [],
    },
    diary: { handle, page: 1, total: 0, entries: [], pages: 1, counts: {} },
    lists: [],
    favorites: [],
    asFollower: 'closed',
  }
}

/** Page `page` of the Diário of the Perfil at `handle`, without the rest
 * of the Perfil; `'unknown'` where she has none for him, null when the
 * engine cannot run. */
async function profileDiaryPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  page: number,
  pageSize = DIARY_PAGE_SIZE,
  as: ViewAs = 'self',
): Promise<ProfileDiaryPage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer, as)
  if (profile === null || profile === 'unknown') return profile
  const read = await engine.run(
    diaryList({ handle, viewer, as, page, pageSize }),
  )
  const diary = await diaryOf(engine, read, viewer, pageSize)
  return diary === null ? null : { diary }
}

/** `/u/<handle>/diario/<id>` (#602): one entry of her Diário; its
 * Curtidas and comments come from `readReactions`. */
type DiaryEntryPage = {
  author: { readonly handle: string; readonly name: string }
  entry: DiaryEntryJson
  /** The film's poster, null where TMDB has none (#1039). */
  cover: string | null
}

/** Her entry `id` as `viewer` sees it; `'unknown'` where he cannot, or it
 * is not hers, null when the engine cannot run. */
async function diaryEntryPage(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<DiaryEntryPage | 'unknown' | null> {
  const entry = await engine.run(diaryEntry({ id, viewer }))
  if (entry.exitCode !== 0) {
    if (entry.output.error.code === 'not_found') return 'unknown'
    logEngineError(entry)
    return null
  }
  if (entry.output.author !== handle) return 'unknown'
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const covers = await engine.run(filmCovers({ films: [entry.output.film] }))
  return {
    author: { handle, name: profile.name },
    entry: entry.output,
    cover:
      covers.exitCode === 0 ? (covers.output[entry.output.film] ?? null) : null,
  }
}

/** A page of her Perfil's "Já viu" (#1681): the films with their posters
 * and counts, how many there are and the cursor of the next page. */
export type ProfileWatchedScreenPage = {
  films: readonly WatchedCard[]
  total: number
  next: string | null
}

/** A page of the "Já viu" of the Perfil at `handle` after `after`, as
 * `viewer` sees it: the same for her and her followers, since a private
 * Diário entry is never in it; `'unknown'` where she has no Perfil for
 * him, null when the engine cannot run (logged). */
async function profileWatchedPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  after?: string,
): Promise<ProfileWatchedScreenPage | 'unknown' | null> {
  const page = await engine.run(
    profileWatched({ handle, viewer, ...(after !== undefined && { after }) }),
  )
  if (page.exitCode !== 0) {
    if (page.output.error.code === 'not_found') return 'unknown'
    logEngineError(page)
    return null
  }
  const [films] = await watchedCards(
    engine,
    [{ handle, films: page.output.films }],
    viewer,
  )
  return {
    films: films ?? [],
    total: page.output.total,
    next: page.output.next,
  }
}

/** Her Perfil as Meu gosto's switch shows it; null while she has no Conta
 * (a Dono from before the sign-up), who has no Perfil to open. */
async function profileSwitch(
  engine: Engine,
  owner: Owner,
): Promise<{
  handle: string
  public: boolean
  /** Whether her followers see everything she watched (#1681). */
  showWatched: boolean
} | null> {
  const outcome = await engine.run(
    publicProfile({ handle: owner.person, viewer: owner.person }),
    { owner: owner.person },
  )
  if (outcome.exitCode !== 0) return null
  return {
    handle: outcome.output.handle,
    public: outcome.output.public,
    showWatched: outcome.output.showWatched ?? true,
  }
}

const profileBack = (notice: ProfileNotice) =>
  destination(`${ACCOUNT_PAGE}?perfil=${notice}#perfil`)

/** The switch's POST: `publico=sim` opens her Perfil, `publico=nao` closes
 * it. Only her own: the engine refuses anyone else's. */
async function profileAction(
  request: ProfileSwitchCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const value = request.data.publicProfile
  if (value !== 'sim' && value !== 'nao') return profileBack('falha')
  const outcome = await engine.run(
    setProfilePublic({
      person: poster.person,
      public: value === 'sim',
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return profileBack('falha')
  }
  return profileBack(value === 'sim' ? 'aberto' : 'fechado')
}

/** The watched switch's POST (#1681): `mostrar=sim` shows her followers
 * everything she watched, `mostrar=nao` keeps it to the Diário and the
 * Listas. Only her own: the engine refuses anyone else's. */
async function showWatchedAction(
  request: ShowWatchedCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const value = request.data.show
  if (value !== 'sim' && value !== 'nao') return profileBack('falha')
  const outcome = await engine.run(
    setShowWatched({
      person: poster.person,
      show: value === 'sim',
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return profileBack('falha')
  }
  return profileBack(value === 'sim' ? 'mostra' : 'esconde')
}

/** The watched switch's route for the app. */
export const serveShowWatched = async (request: ShowWatchedCommand) => {
  const { owner, origin } = await identity(request.http)
  return showWatchedAction(request, owner, appEngine(), origin)
}

/** "Já viu" for the app. */
export const appProfileWatchedPage = (
  handle: string,
  viewer: string | null,
  after?: string,
) => profileWatchedPage(appEngine(), handle, viewer, after)

/** The switch's route for the app. */
export const serveProfileSwitch = async (request: ProfileSwitchCommand) => {
  const { owner, origin } = await identity(request.http)
  return profileAction(request, owner, appEngine(), origin)
}

/** `/u/<handle>` for the app, as the logged-in Pessoa sees it. */
export const appProfilePage = (
  handle: string,
  viewer: string | null,
  page: number,
  as: ViewAs = 'self',
) => profilePage(appEngine(), handle, viewer, page, DIARY_PAGE_SIZE, as)

/** A page of the Perfil's Diário for the app. */
export const appProfileDiaryPage = (
  handle: string,
  viewer: string | null,
  page: number,
  as: ViewAs = 'self',
) => profileDiaryPage(appEngine(), handle, viewer, page, DIARY_PAGE_SIZE, as)

/** `/u/<handle>/diario/<id>` for the app. */
export const appDiaryEntryPage = (
  handle: string,
  id: string,
  viewer: string | null,
) => diaryEntryPage(appEngine(), handle, id, viewer)

/** Meu gosto's switch for the app. */
export const appProfileSwitch = (owner: Owner) =>
  profileSwitch(appEngine(), owner)
