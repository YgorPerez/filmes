import type { ReactionsCommand } from '#/content/reactions'
import {
  type EpisodeConversation,
  type HistorySeries,
  type ProfileSearchView,
  FLAG_REASON_LABELS,
} from '@filmes/finder/social-views'
import { firstFilms } from '@filmes/finder/list-card'
import { playbackFractions } from './playback-fractions'
import { outsideReviewViews } from './outside-reviews'
import { newsOf } from './title-news'
import { isCrawler } from '#/content/crawler'
import { titleWriteupsPage } from './title-page'
import {
  acceptInvite,
  cancelInvite,
  inviterOf,
  inviteSite,
  inviteView,
  makeInvite,
  type InviteLink,
} from './friend-invite'
import {
  type Result,
  authorize,
  actingIdentity,
  isResult,
  destination,
  failureOf,
  rejected,
} from './form-post'
import {
  correctEpisode,
  episodeHistory,
  filmCovers,
  listClone,
  listCreate,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  titlesOverLimit,
  publicProfile,
  profileShowStates,
  type ShowState,
  type Engine,
  type ErrorOutput,
  type FilmListJson,
  followSuggestions,
  hasAccount,
  searchProfiles,
  type Outcome,
  followers,
  following,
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
  type FlagView,
  historyDay,
  historyWatch,
  setProfilePublic,
  setShowHistory,
  type HistoryDay,
  type HistoryItem,
  type SeenCounts,
  type HistoryPage,
  type KindSides,
  type ViewAs,
  feed,
  FEED_PAGE_SIZE,
  filmTileMeta,
  socialCounts,
  type FeedItem,
  type FeedBlockWatch,
  BLOCK_ID,
  watchBlock,
  type WatchBlock,
  type FilmTileMeta,
  history,
  sessionWatchPrivacy,
  traktWatchEdit,
  traktWatchRemove,
  type TraktWatchResult,
  publicWriteups,
  PUBLIC_REVIEWS_PAGE_SIZE,
  comment,
  commentEdit,
  commentRemove,
  heart,
  publicComments,
  socialTarget,
  unheart,
  type PublicCommentJson,
  addToHouseholdList,
  householdSeen,
  listHouseholds,
  readHouseholdList,
  removeFromHouseholdList,
  householdProgress,
  markHouseholdEpisodes,
  requestToday,
  audioProfile,
  yearsInReview,
  showEpisodes,
  unmarkHouseholdEpisodes,
  type EpisodeJson,
  type HouseholdProgressResult,
  type MarkHouseholdEpisodesResult,
  type ShowEpisodesResult,
  resolvePerson,
} from '@filmes/engine'
import type {
  ListEdit,
  ModerationActionCommand,
  ProfileSwitchCommand,
  ShowHistoryCommand,
  HistoryCommand,
  HistoryInput,
  HouseholdListCommand,
  LinkListCommand,
  HouseholdShowsCommand,
} from '#/content/lists'
import type { FollowCommand } from '#/content/follow'
import {
  listEditorPath,
  MY_LISTS,
  type ListRefusal,
  householdPath,
  HOUSEHOLDS_PATH,
  noFilmPicked,
  parseHouseholdListForm,
  type HouseholdListForm,
  HOUSEHOLD_SHOWS_ANCHOR,
} from '#/content/session-request'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import type { FollowNotice, ProfileNotice } from '#/content/owner'
import {
  parseHistoryForm,
  type HistoryNotice,
  type HistoryPost,
  type HistoryRefusal,
  type HistoryWarning,
  parseReactionForm,
  reactionsHref,
  type ReactionPost,
  parseShowMarking,
  showDoneQuery,
  type ShowDone,
  type ShowMarking,
} from '#/content/person-action'
import {
  BLOCKED_PATH,
  moderationBack,
  parseModeration,
  type ModerationAction,
} from '#/content/moderation-form'
import { type PersonAction } from '#/content/person-form'
import {
  type ModerationNotice,
  type ModerationRefusal,
} from '#/content/moderation-search'
import { MY_PROFILE_PATH } from '@filmes/finder/settings'
import { HISTORY_PATH } from '#/content/history-paths'
import { type ReactionAnswer } from '#/content/reaction-search'
import {
  ACCOUNT_PAGE,
  sessionLinkSearch,
  sessionLinkPath,
} from '#/content/paths'
import { type ProfileFavorite, withPosters } from './favorites'
import { peopleFromEngine, type People } from './people'
import { cardsById, resolveSessionLink, type WantedList } from './session-link'
import { WANTED_COPY } from '#/ui/household-settings'
import { shortDate } from '#/ui/dates'
import { fromThisSite, serverEnv } from './server-env'
import type { ShowEntry, WatchingShow } from './film-page'

// The Listas of the app (#596, map #459): hers at `/listas`, her editor, the page anyone opens under her Perfil, and
// the four posts (create, save, delete, copy), over the engine's Listas (#595) and its Visibilidade. A Lista someone
// may not see is the same 404 as one that does not exist.

type Command<T> = { http: Request; headers: Headers; data: T }

/** Who looks at a public Lista: her, another logged-in Pessoa (who may
 * copy it), or a visitor with no login. */
type ListViewer = 'owner' | 'other' | 'visitor'

/** What `/u/<handle>/lista/<id>` shows. */
export type PublicList = {
  fractions?: Record<string, number>
  list: FilmListJson
  /** Her name, as her Perfil says it. */
  name: string
  /** Each film's poster, or null. */
  covers: Record<string, string | null>
  viewer: ListViewer
}

/** As the logged-in Pessoa: her Conta, or the Dono's. */
const as = (owner: Pick<Owner, 'person'>) => ({ owner: owner.person })

/** The Listas of the Perfil at `handle` that `viewer` sees, the last edited first (the `ListsView` of the phone, #2155): all of hers,
 * the public ones of another; `'unknown'` where she has no Perfil for him, null when the engine cannot run. */
export async function listsView(
  engine: Engine,
  handle: string,
  viewer: string,
): Promise<
  { person: string; lists: readonly FilmListJson[] } | 'unknown' | null
> {
  const outcome = await engine.run(listsOf({ handle, viewer }), {
    owner: viewer,
  })
  if (outcome.exitCode === 0)
    return { person: handle, lists: outcome.output.lists }
  if (outcome.output.error.code === 'not_found') return 'unknown'
  logEngineError(outcome)
  return null
}

/** The posters a Lista's card shows (#2986): of its first films, by film.
 * Without them the card writes the titles. */
async function listCovers(
  engine: Engine,
  lists: readonly Pick<FilmListJson, 'items'>[],
): Promise<Record<string, string | null>> {
  const films = [
    ...new Set(
      lists.flatMap((list) => firstFilms(list).map((item) => item.film)),
    ),
  ]
  if (films.length === 0) return {}
  const covers = await engine.run(filmCovers({ films }))
  if (covers.exitCode === 0) return covers.output
  logEngineError(covers)
  return {}
}

export type MyLists = {
  lists: readonly FilmListJson[]
  covers: Record<string, string | null>
}

/** Her Listas, the last edited first, with their cards' posters; null when
 * the engine cannot run. A Dono with no Perfil yet has none. */
export async function myLists(
  engine: Engine,
  owner: Owner,
): Promise<MyLists | null> {
  const view = await listsView(engine, owner.person, owner.person)
  if (view === null) return null
  const lists = view === 'unknown' ? [] : view.lists
  return { lists, covers: await listCovers(engine, lists) }
}

/** Her Lista for the editor; `'unknown'` when it is not hers. */
export async function listEditor(
  engine: Engine,
  owner: Owner,
  id: string,
): Promise<FilmListJson | 'unknown' | null> {
  const outcome = await engine.run(
    listGet({ id, viewer: owner.person }),
    as(owner),
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'not_found') return 'unknown'
    logEngineError(outcome)
    return null
  }
  return outcome.output.owner === owner.person ? outcome.output : 'unknown'
}

async function listPosters(
  engine: Engine,
  list: FilmListJson,
  viewer: string | null,
) {
  const films = list.items.map((item) => item.film)
  const [covers, fractions] = await Promise.all([
    engine.run(filmCovers({ films })),
    viewer === null ? {} : playbackFractions(engine, viewer, films),
  ])
  return { covers: covers.exitCode === 0 ? covers.output : {}, fractions }
}

/** The builder's answer to an engine that refused: what is not there, or null after the log says why. */
function unseen(outcome: { exitCode: number; output: ErrorOutput }) {
  if (outcome.output.error.code === 'not_found') return 'unknown' as const
  logEngineError(outcome)
  return null
}

/** Whose Perfil `handle` is, as `viewer` sees it. A Pessoa without a Conta has none, but what is hers opens to
 * herself, in her profile of the Casa (#3680); to anyone else she stays unknown. */
async function listOwner(
  engine: Engine,
  handle: string,
  viewer: string | null,
) {
  const profile = await engine.run(publicProfile({ handle, viewer }))
  if (profile.exitCode === 0) return profile.output
  const refusal = unseen(profile)
  if (refusal !== 'unknown' || viewer !== handle) return refusal
  const own = await engine.run(resolvePerson(handle))
  return own.exitCode === 0
    ? { handle: own.output.slug, name: own.output.name }
    : unseen(own)
}

/** The Lista at `handle`'s Perfil, as `viewer` sees it. */
export async function publicList(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<PublicList | 'unknown' | null> {
  const [profile, list] = await Promise.all([
    listOwner(engine, handle, viewer),
    engine.run(listGet({ id, viewer })),
  ])
  if (profile === 'unknown' || profile === null) return profile
  if (list.exitCode !== 0) return unseen(list)
  if (list.output.owner !== profile.handle) return 'unknown'
  return {
    list: list.output,
    name: profile.name,
    ...(await listPosters(engine, list.output, viewer)),
    viewer:
      viewer === null
        ? 'visitor'
        : viewer === list.output.owner
          ? 'owner'
          : 'other',
  }
}

/** The refusal a page says for an engine error. */
function refusalOf(outcome: { output: ErrorOutput }): ListRefusal {
  const { code, reason } = outcome.output.error
  if (reason === 'name_required') return 'titulo'
  if (reason === 'name_too_long') return 'longo'
  if (reason === 'too_many_films') return 'muitos'
  if (code === 'unknown_film') return 'filme'
  logEngineError(outcome)
  return code === 'not_found' ? 'falha' : failureOf(outcome)
}

const refused = (path: string, refusal: ListRefusal, hash = '') =>
  destination(`${path}?erro=${refusal}${hash}`)

/** A new Lista of `poster`, private until she makes it public: the site's "Nova Lista" and the phone's (#2155). One
 * made from a card starts with its title (`films`, #2986). */
export const runListCreate = (
  engine: Engine,
  poster: Pick<Owner, 'person'>,
  title: string,
  {
    films = [],
    operationKey,
  }: { films?: string[]; operationKey?: string } = {},
) =>
  engine.run(
    listCreate({
      title: title.trim(),
      visibility: 'private',
      items: films.map((film) => ({ film })),
      operationKey,
    }),
    as(poster),
  )

type ListItems = readonly { film: string; note: string | null }[]

/** `items` with the titles over the limit of a child's profile someone else opened (`child-profile.ts`), each after
 * the one it followed: her editor never got them, so a Lista without them is not her taking them out (#3680). The failure
 * when the engine cannot say: saved without them, they would be gone. */
async function withUnseen(
  engine: Engine,
  poster: Pick<Owner, 'person' | 'borrowed'>,
  id: string,
  items: ListItems,
) {
  if (!poster.borrowed) return { items }
  const { person } = poster
  const stored = await engine.run(listGet({ id, viewer: person }))
  if (stored.exitCode !== 0) return { failed: stored }
  const before = stored.output.items
  const over = await engine.run(
    titlesOverLimit(
      [person],
      before.map((item) => item.film),
    ),
  )
  if (over.exitCode !== 0) return { failed: over }
  const unseen = new Set<string>(over.output)
  const all = items.filter((item) => !unseen.has(item.film))
  before.forEach(({ film, note }, at) => {
    if (!unseen.has(film)) return
    const after = before[at - 1]?.film
    // Not found is -1: it goes first.
    const place = all.findIndex((item) => item.film === after) + 1
    all.splice(place, 0, { film, note })
  })
  return { items: all }
}

/** The whole Lista as `poster` saves it: the site's editor and the phone's (#2155). */
export const runListSave = async (
  engine: Engine,
  poster: Pick<Owner, 'person' | 'borrowed'>,
  list: {
    id: string
    title: string
    description: string | null
    ranked: boolean
    visibility: 'public' | 'private'
    items: ListItems
  },
) => {
  const whole = await withUnseen(engine, poster, list.id, list.items)
  if (whole.failed) return whole.failed
  return engine.run(
    listEdit({
      ...list,
      description: list.description || null,
      items: [...whole.items],
    }),
    as(poster),
  )
}

/** "Nova lista": a private Lista with the title, in her editor. She makes
 * it public when it is ready. */
export async function createAction(
  request: Command<{ title: string }>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const outcome = await runListCreate(engine, poster, request.data.title)
  if (outcome.exitCode !== 0) return refused(MY_LISTS, refusalOf(outcome))
  return destination(`${listEditorPath(outcome.output.id)}?feito=criada`)
}

export async function saveAction(
  request: Command<ListEdit>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  return applyListEdit(request.data, poster, engine)
}
export async function applyListEdit(
  data: ListEdit,
  poster: Owner,
  engine: Engine,
) {
  const editor = listEditorPath(data.id)
  const outcome = await runListSave(engine, poster, data)
  if (outcome.exitCode !== 0) return refused(editor, refusalOf(outcome))
  return destination(`${editor}?feito=salva`)
}

/** "Excluir lista": hers, for good. */
export async function deletePersonalList(
  engine: Engine,
  poster: Owner,
  id: string,
) {
  const outcome = await engine.run(listDelete({ id }), as(poster))
  if (outcome.exitCode !== 0)
    return refused(listEditorPath(id), refusalOf(outcome))
  return destination(`${MY_LISTS}?feito=excluida`)
}

/** "Copiar para mim": a private copy of a Lista she sees, in her editor. */
export async function cloneAction(
  request: Command<{ id: string }>,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const id = request.data.id
  const outcome = await engine.run(listClone({ id }), as(poster))
  if (outcome.exitCode !== 0) return refused(MY_LISTS, refusalOf(outcome))
  return destination(`${listEditorPath(outcome.output.id)}?feito=copiada`)
}

const serve =
  <T>(
    action: (
      request: Command<T>,
      owner: Owner | null,
      engine: Engine,
      origin: string | undefined,
    ) => Promise<Result>,
  ) =>
  async (request: Command<T>) => {
    const { owner, origin } = await actingIdentity(request.http)
    return action(request, owner, appEngine(), origin)
  }

export async function editCaller(http: Request) {
  const { owner, origin } = await actingIdentity(http)
  if (!owner || isResult(authorize(http, owner, origin))) return null
  return {
    owner,
    engine: appEngine(),
    path: serverEnv().AUTH_DATABASE_PATH + '.edits.lock',
  }
}
export const serveClone = serve(cloneAction)

/** Her Listas for the app. */
export const appMyLists = (owner: Owner) => myLists(appEngine(), owner)

/** Her editor for the app, with each film's poster (#1044): a row shows
 * it small beside the title. */
export async function appListEditor(owner: Owner, id: string) {
  const engine = appEngine()
  const list = await listEditor(engine, owner, id)
  if (list === null || list === 'unknown') return list
  return { list, ...(await listPosters(engine, list, owner.person)) }
}

/** A public Lista for the app. */
export const appPublicList = (
  handle: string,
  id: string,
  viewer: string | null,
) => publicList(appEngine(), handle, id, viewer)

// Seguir on the Perfil (#599, map #459): whether the logged-in Pessoa follows the one at `/u/<handle>`, the button's
// POST (`follow`, `unfollow`, #597) and the pages of who follows a Perfil and whom it follows. What the engine gives
// went through the Visibilidade: a closed Perfil, a Pessoa without her own Conta and an unknown handle are the same
// 404. Server only.

/** Whether `owner` follows the Perfil at `handle`; null where the button
 * has no place: no one logged in, her own Perfil, or a Pessoa who cannot
 * follow (no Conta of her own). */
export async function followState(
  engine: Engine,
  handle: string,
  owner: Owner | null,
): Promise<{ following: boolean } | null> {
  if (owner === null || owner.person === handle) return null
  if (outputOf(await engine.run(hasAccount(owner.person))) !== true) return null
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

/** Follows the Perfil at `handle` as `poster` (`on`), or stops: the site's button and the phone's (#2155). */
export const runFollow = (
  engine: Engine,
  poster: Owner,
  handle: string,
  on: boolean,
) => {
  const input = {
    handle,
    author: { name: poster.name, email: poster.email },
  }
  return engine.run(on ? follow(input) : unfollow(input), {
    owner: poster.person,
  })
}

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
  const outcome = await runFollow(engine, poster, handle, action === 'seguir')
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code !== 'invalid_usage') logEngineError(outcome)
    return back(handle, 'falha')
  }
  return back(handle, action === 'seguir' ? 'seguindo' : 'deixou')
}

/** The button's route for the app. */
export const serveFollow = async (request: FollowCommand, handle: string) => {
  const { owner, origin } = await actingIdentity(request.http)
  return followAction(request, owner, appEngine(), origin, handle)
}

// The Convite de amizade (#3201): the site's own requests, as whoever is logged in.

const fromSite = (request: Request) => {
  if (!fromThisSite(request, serverEnv().APP_ORIGIN))
    throw new Error('Forbidden')
}

export const appInviteView = (owner: Owner) =>
  inviteView(appEngine(), owner, inviteSite())

export const serveInvite = (request: Request, owner: Owner, open: boolean) => {
  fromSite(request)
  return makeInvite(appEngine(), owner, inviteSite(), open)
}

export const serveInviteCancel = (request: Request, owner: Owner) => {
  fromSite(request)
  return cancelInvite(appEngine(), owner)
}

export const serveInviter = (
  request: Request,
  link: InviteLink,
  viewer: string | null,
) => {
  fromSite(request)
  return inviterOf(appEngine(), link, viewer, inviteSite().database)
}

export const serveInviteAccept = (
  request: Request,
  owner: Owner,
  link: InviteLink & { open: boolean },
) => {
  fromSite(request)
  return acceptInvite(appEngine(), owner, link, inviteSite().database)
}

export type FollowSide = 'followers' | 'following'

/** `/u/<handle>/seguidores` or `/seguindo`: whose list it is and a page. */
export type FollowListPage = { profile: PublicProfile; list: FollowList }

/** A page of who follows the Perfil at `handle` (`followers`) or whom it
 * follows (`following`), as `viewer` sees it; `'unknown'` where she has no
 * Perfil for him, null when the engine cannot run. */
export async function followListPage(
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

// Moderação on the app (#604, map #459, the engine's #603): the forms of `/moderacao/acao` (a Denúncia and a Bloqueio
// from a Perfil, Desbloquear in Meu gosto, and the admins' Ocultar, Manter and Ocultar perfil in Operações), the
// admins' queue, her Bloqueados and a Perfil as the logged-in Pessoa sees it, with the notice of an Oculto. Every
// call runs as the request's Conta (`engine.ts`). Server only.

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
function profileRefusalOf(outcome: { output: ErrorOutput }): ModerationRefusal {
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
    return destination(`${back}?moderacao-erro=${profileRefusalOf(done)}`)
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
  const { owner, origin } = await actingIdentity(request.http)
  return moderationAction(request, owner, appModeration(), origin)
}

/** The admins' queue for the app. */
export const appFlagsQueue = () => flagsQueuePage(appModeration())

/** Her Bloqueados for the app. */
export const appBlocked = () => blockedPage(appModeration())

/** A Perfil for the app, as `viewer` sees it. */
export const appProfile = (handle: string, viewer: string | null) =>
  moderatedProfilePage(appModeration(), handle, viewer)

// Adicionar amigos (#929, #3200): the public Perfis whose name or handle has the text (`searchProfiles`) or, without
// one, the ones of the Pessoas she shared a Sessão or a Casa with (`followSuggestions`) and how many she follows. The
// engine already passed them through the Visibilidade. Server only.

/** The search or the suggestions for `viewer`; a part the engine could
 * not read comes out empty. */
export async function profileSearch(
  engine: Engine,
  viewer: string,
  query: string,
): Promise<ProfileSearchView> {
  const options = { owner: viewer }
  if (outputOf(await engine.run(hasAccount(viewer))) === false)
    return { query, results: [], suggestions: [], follows: null, noConta: true }
  if (query !== '') {
    const found = await engine.run(searchProfiles({ viewer, query }), options)
    return { query, results: outputOf(found) ?? [], suggestions: [] }
  }
  const [suggested, follows] = await Promise.all([
    engine.run(followSuggestions({ viewer }), options),
    engine.run(following({ handle: viewer, viewer }), options),
  ])
  return {
    query,
    results: [],
    suggestions: outputOf(suggested) ?? [],
    follows: outputOf(follows)?.total ?? null,
  }
}

/** The search for the app. */
export const appProfileSearch = (viewer: string, query: string) =>
  profileSearch(appEngine(), viewer, query)

// The Perfil (#594, map #459): what `/u/<handle>` shows anyone, through the Visibilidade of the engine (`publicProfile`,
// `listsOf`), and the switch on Meu gosto that opens or closes hers (`setProfilePublic`). A closed Perfil, a Pessoa without
// her own Conta and an unknown handle are the same 404. Server only.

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

/** What `/u/<handle>` shows: the Perfil and her Listas (#596); her Histórico comes on its own (`historyPage`). */
export type ProfilePage = {
  /** A profile of the Casa without a Conta: no Perfil of hers to see. */
  noConta?: true
  profile: PublicProfile
  lists: readonly FilmListJson[]
  /** The posters of the Listas' cards, by film. */
  listCovers?: Readonly<Record<string, string | null>>
  /** Her Favoritos (#1174), each with its poster. */
  favorites: readonly ProfileFavorite[]
  /** The séries she paused and the ones she left, as he may see them (#4190). */
  aside?: ProfileAside
  /** The Avatar she chose (#1951), only in her own view: to anyone else, her initial. */
  avatar?: string
  /** Hoje: the latest of the Diário say the year of another one. */
  today?: string
  /** Only on her own Perfil seen as a follower (#1683): `open`, or
   * `closed` when no one else sees it (closed or Oculto), and then the
   * page holds her name and nothing of hers. */
  asFollower?: 'open' | 'closed'
}

export type ProfileAside = Readonly<
  Record<ShowState, readonly ProfileFavorite[]>
>

/** The séries she put aside, with their posters; none when there is none or
 * the engine cannot say (logged): the Perfil does without. */
async function asideOf(
  engine: Engine,
  asked: Parameters<typeof profileShowStates>[0],
): Promise<{ aside?: ProfileAside }> {
  const read = await engine.run(profileShowStates(asked))
  if (read.exitCode !== 0) {
    logEngineError(read)
    return {}
  }
  const { paused, left } = read.output
  if (paused.length + left.length === 0) return {}
  const posters = (shows: typeof paused) =>
    withPosters(
      engine,
      shows.map(({ show, ...title }) => ({ ...title, film: show })),
    )
  const [stopped, gone] = await Promise.all([posters(paused), posters(left)])
  return { aside: { paused: stopped, left: gone } }
}

/** The Perfil at `handle` as `viewer` sees it; `'unknown'` where she has
 * none for him, null when the engine cannot run. With `as: 'follower'`
 * (#1683), her own Perfil as one of her followers sees it: when they see
 * none, the page says so with her name and nothing of hers. */
export async function profilePage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  as: ViewAs = 'self',
): Promise<ProfilePage | 'unknown' | null> {
  const profile = await profileOf(engine, handle, viewer, as)
  if (as === 'follower' && profile === 'unknown')
    return closedToFollowers(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const [lists, favorites, avatar, day, aside] = await Promise.all([
    engine.run(listsOf({ handle, viewer, as })),
    withPosters(engine, profile.favorites),
    viewer === handle && as === 'self' ? avatarIn(engine, handle) : undefined,
    engine.run(requestToday),
    asideOf(engine, { handle, viewer, as }),
  ])
  if (lists.exitCode !== 0) {
    logEngineError(lists)
    return null
  }
  return {
    ...aside,
    profile,
    lists: lists.output.lists,
    listCovers: await listCovers(engine, lists.output.lists),
    favorites,
    ...(avatar !== undefined && { avatar }),
    ...(day.exitCode === 0 && { today: day.output }),
    ...(as === 'follower' && { asFollower: 'open' as const }),
  }
}

/** Her own page of `profilePage`, for a profile opened in its Casa (#3680).
 * A Pessoa without a Conta has no Perfil, but her Listas are hers: the page
 * comes closed and with no day (`memberSince`). */
export async function ownProfilePage(
  engine: Engine,
  person: string,
): Promise<ProfilePage | 'unknown' | null> {
  const page = await profilePage(engine, person, person)
  if (page !== 'unknown') return page
  const [found, lists, avatar, aside] = await Promise.all([
    engine.run(resolvePerson(person)),
    listsView(engine, person, person),
    avatarIn(engine, person),
    asideOf(engine, { handle: person, viewer: person }),
  ])
  if (found.exitCode !== 0) {
    logEngineError(found)
    return null
  }
  if (lists === null || lists === 'unknown') return lists
  return {
    noConta: true,
    ...aside,
    profile: {
      handle: person,
      name: found.output.name,
      memberSince: '',
      public: false,
      counts: {
        lists: lists.lists.length,
        followers: 0,
        following: 0,
        watched: 0,
        history: 0,
        shows: 0,
      },
      favorites: [],
    },
    lists: lists.lists,
    listCovers: await listCovers(engine, lists.lists),
    favorites: [],
    ...(avatar !== undefined && { avatar }),
  }
}

/** The Avatar `person` chose; none while she keeps her initial. */
async function avatarIn(engine: Engine, person: string) {
  const read = await engine.run(audioProfile({ person }), { owner: person })
  return read.exitCode === 0 ? read.output.avatar : undefined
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
      counts: {
        lists: 0,
        followers: 0,
        following: 0,
        watched: 0,
        history: 0,
        shows: 0,
      },
      favorites: [],
    },
    lists: [],
    favorites: [],
    asFollower: 'closed',
  }
}

/** `/u/<handle>/historico/<id>` (#602, #1743): one watch of her Histórico, by its id or the id of the Diário entry it was
 * (#1744); its Curtidas and comments come from `readReactions`. */
type HistoryWatchPage = {
  kind: 'watch'
  author: { readonly handle: string; readonly name: string }
  watch: HistoryItem
  /** The film's poster, null where TMDB has none (#1039). */
  cover: string | null
}

/** Her watch `id` as `viewer` sees it; `'unknown'` where he cannot, null when the engine cannot run. */
async function historyWatchPage(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
): Promise<HistoryWatchPage | 'unknown' | null> {
  const watch = await engine.run(historyWatch({ person: handle, id, viewer }))
  if (watch.exitCode !== 0) {
    if (watch.output.error.code === 'not_found') return 'unknown'
    logEngineError(watch)
    return null
  }
  const profile = await profileOf(engine, handle, viewer)
  if (profile === null || profile === 'unknown') return profile
  const covers = await engine.run(filmCovers({ films: [watch.output.film] }))
  return {
    kind: 'watch',
    author: { handle, name: profile.name },
    watch: watch.output,
    cover:
      covers.exitCode === 0 ? (covers.output[watch.output.film] ?? null) : null,
  }
}

/** Display fields belong to the reader and stay out of the recorded watch. */
type WatchNames = Pick<FilmTileMeta, 'secondTitle'>

/** A watch of a block with its film's poster. */
export type BlockWatchCard = FeedBlockWatch &
  WatchNames & { readonly poster: string | null }

/** What a page of many watches shows: a Feed block (#2960), or one import day (#1747), whose links and Curtidas stay. */
export type WatchesView = Omit<WatchBlock, 'watches'> & {
  readonly watches: readonly BlockWatchCard[]
}

/** The page; its Curtidas and comments come from `readReactions`. */
export type WatchesPage = {
  kind: 'watches'
  author: { readonly handle: string; readonly name: string }
  block: WatchesView
}

/** An import day as the page of a block shows it, whole. */
const blockOfDay = (day: HistoryDay): WatchBlock => ({
  id: day.id,
  target: day.target,
  films: day.watches.length,
  from: day.day,
  to: day.day,
  source: day.source.kind,
  watches: day.watches.map((watch) => ({ ...watch, with: null })),
  next: null,
  visibility: day.visibility,
  ...(day.hidden && { hidden: day.hidden }),
})

type BlockRead = {
  person: string
  id: string
  viewer: string | null
  before?: string
  limit?: number
}

const readBlock = async (
  engine: Engine,
  read: BlockRead,
): Promise<Outcome<WatchBlock>> => {
  if (BLOCK_ID.test(read.id)) return engine.run(watchBlock(read))
  const day = await engine.run(historyDay(read))
  return day.exitCode === 0 ? { ...day, output: blockOfDay(day.output) } : day
}

/** Her block or import day `id` as `viewer` sees it, from `before` on; `'unknown'` where he cannot, null when the engine
 * cannot run. */
export async function watchesPage(
  engine: Engine,
  handle: string,
  id: string,
  viewer: string | null,
  before?: string,
  limit?: number,
): Promise<WatchesPage | 'unknown' | null> {
  const [block, profile] = await Promise.all([
    readBlock(engine, {
      person: handle,
      id,
      viewer,
      ...(before !== undefined && { before }),
      ...(limit !== undefined && { limit }),
    }),
    profileOf(engine, handle, viewer),
  ])
  if (block.exitCode !== 0) {
    if (block.output.error.code === 'not_found') return 'unknown'
    logEngineError(block)
    return null
  }
  if (profile === null || profile === 'unknown') return profile
  const cards = await tileMetaById(
    engine,
    block.output.watches.map((watch) => watch.film),
    viewer,
  )
  return {
    kind: 'watches',
    author: { handle, name: profile.name },
    block: {
      ...block.output,
      watches: block.output.watches.map(cardOf(cards)),
    },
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
  /** "Mostrar meu Histórico no Perfil" (#1743). */
  showHistory: boolean
} | null> {
  const outcome = await engine.run(
    publicProfile({ handle: owner.person, viewer: owner.person }),
    { owner: owner.person },
  )
  if (outcome.exitCode !== 0) return null
  return {
    handle: outcome.output.handle,
    public: outcome.output.public,
    showHistory: outcome.output.showHistory ?? true,
  }
}

/** Back to the switches: her Conta's page, or Editar perfil in a profile someone
 * else opened, where that page is closed. */
const profileBack = (notice: ProfileNotice, { borrowed }: Owner) =>
  destination(
    `${borrowed ? MY_PROFILE_PATH : ACCOUNT_PAGE}?perfil=${notice}#perfil`,
  )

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
  if (value !== 'sim' && value !== 'nao') return profileBack('falha', poster)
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
    return profileBack('falha', poster)
  }
  return profileBack(value === 'sim' ? 'aberto' : 'fechado', poster)
}

/** The watched switch's POST (#1681): `mostrar=sim` shows her followers
 * everything she watched, `mostrar=nao` keeps it to the Listas. Only her own: the engine refuses anyone else's. */
async function showHistoryAction(
  request: ShowHistoryCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const value = request.data.show
  if (value !== 'sim' && value !== 'nao') return profileBack('falha', poster)
  const outcome = await engine.run(
    setShowHistory({
      person: poster.person,
      show: value === 'sim',
      author: { name: poster.name, email: poster.email },
    }),
    { owner: poster.person },
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return profileBack('falha', poster)
  }
  return profileBack(value === 'sim' ? 'mostra' : 'esconde', poster)
}

/** The watched switch's route for the app. */
export const serveShowHistory = async (request: ShowHistoryCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return showHistoryAction(request, owner, appEngine(), origin)
}

/** The switch's route for the app. */
export const serveProfileSwitch = async (request: ProfileSwitchCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return profileAction(request, owner, appEngine(), origin)
}

/** `/u/<handle>` for the app, as the logged-in Pessoa sees it. */
export const appProfilePage = (
  handle: string,
  viewer: string | null,
  as: ViewAs = 'self',
) => profilePage(appEngine(), handle, viewer, as)

/** `/u/<handle>/historico/<id>` for the app. */
export const appHistoryWatchPage = (
  handle: string,
  id: string,
  viewer: string | null,
) => historyWatchPage(appEngine(), handle, id, viewer)

/** `watchesPage` for the app. */
export const appWatchesPage = (
  handle: string,
  id: string,
  viewer: string | null,
  before?: string,
) => watchesPage(appEngine(), handle, id, viewer, before)

/** Meu gosto's switch for the app. */
export async function appYou(owner: Owner) {
  const engine = appEngine()
  const person = owner.person
  const [avatar, profile, years, today] = await Promise.all([
    avatarIn(engine, person),
    profileSwitch(engine, owner),
    engine.run(yearsInReview({ person })),
    engine.run(requestToday),
  ])
  return {
    person,
    avatar,
    visibility: profile?.public ?? null,
    year:
      (years.exitCode === 0 ? years.output[0] : undefined) ??
      (today.exitCode === 0 ? Number(today.output.slice(0, 4)) : null),
  }
}

export const appProfileSwitch = (owner: Owner) =>
  profileSwitch(appEngine(), owner)

// The Feed page (#599, map #459; from the Histórico since #1746, map #1740): what the Pessoas she follows watched, from
// every source, and the Listas they made or changed (`feed`), each with the poster of its film (of a Lista, the first one's; of a
// block, each one's), the reader's title and its Curtidas and comments (#1039). The engine already passed every
// item through the Visibilidade. Server only.

/** An item's Curtidas and comments, as the viewer sees them. */
export type FeedCounts = {
  readonly hearts: number
  readonly comments: number
  /** Whether the viewer hearted it; without it, what is hers takes no heart. */
  readonly hearted?: boolean
}

type FeedListItem = Extract<FeedItem, { kind: 'list' }>

/** A Lista with the poster of each film it shows. */
type FeedListCard = Omit<FeedListItem, 'list'> & {
  readonly list: Omit<FeedListItem['list'], 'preview'> & {
    readonly preview: readonly (FeedListItem['list']['preview'][number] & {
      readonly poster: string | null
    })[]
  }
}

/** An item with the poster of its film, the reader's title
 * when it has one, and its counts when they could be read. */
export type FeedCard = (
  | (Extract<FeedItem, { kind: 'watch' | 'session' }> & {
      readonly watch: WatchNames
    })
  | FeedListCard
  | (Omit<Extract<FeedItem, { kind: 'block' }>, 'watches'> & {
      readonly watches: readonly BlockWatchCard[]
    })
) & {
  /** What its Curtidas and comments are about. */
  target: string
  poster: string | null
  counts?: FeedCounts
}

export type FeedScreenPage = {
  items: readonly FeedCard[]
  /** The `before` of the next page; null on the last. */
  next: string | null
}

/** The item a Curtida or a comment is about: a watch's own (the Diário entry it was, #1744, or her watched mark of the film,
 * #1678), a block's (#2960). */
const targetOf = (item: FeedItem): string => {
  switch (item.kind) {
    case 'list':
      return `list:${item.list.id}`
    case 'block':
      return item.target
    default:
      return item.watch.target
  }
}

/** The counts of each item by target; none when the engine fails (logged),
 * the Feed showing without them. */
async function countsOf(
  engine: Engine,
  targets: readonly string[],
  viewer: string,
): Promise<ReadonlyMap<string, FeedCounts>> {
  if (targets.length === 0) return new Map()
  const outcome = await engine.run(
    socialCounts({ targets: [...targets], viewer }),
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return new Map()
  }
  return new Map(
    outcome.output.map((c) => [
      c.target,
      { hearts: c.hearts, comments: c.comments, hearted: c.hearted },
    ]),
  )
}

/** The films an item shows, the one it is about first. */
const filmsOf = (item: FeedItem): readonly string[] => {
  switch (item.kind) {
    case 'list':
      return item.list.preview.map(({ film }) => film)
    case 'block':
      return item.watches.map(({ film }) => film)
    default:
      return [item.watch.film]
  }
}

async function tileMetaById(
  engine: Engine,
  ids: readonly string[],
  viewer: string | null,
): Promise<ReadonlyMap<string, FilmTileMeta>> {
  if (ids.length === 0) return new Map()
  const tiles = await engine.run(
    filmTileMeta(ids),
    viewer ? { reader: viewer } : {},
  )
  return new Map(tiles.exitCode === 0 ? tiles.output.map((t) => [t.id, t]) : [])
}

/** A watch with the reader's title, when it has one. */
const titled =
  (cards: ReadonlyMap<string, FilmTileMeta>) =>
  <T extends { film: string; title: string }>(watch: T): T & WatchNames => {
    const card = cards.get(watch.film)
    return card
      ? { ...watch, title: card.title, secondTitle: card.secondTitle }
      : watch
  }

/** The same, with the poster. */
const cardOf =
  (cards: ReadonlyMap<string, FilmTileMeta>) =>
  (watch: FeedBlockWatch): BlockWatchCard => ({
    ...titled(cards)(watch),
    poster: cards.get(watch.film)?.poster ?? null,
  })

/** A page of `viewer`'s Feed after `before`; null when the engine cannot
 * run. */
export async function feedPage(
  engine: Engine,
  viewer: string,
  before?: string,
  limit = FEED_PAGE_SIZE,
): Promise<FeedScreenPage | null> {
  const page = await engine.run(
    feed({ viewer, limit, ...(before !== undefined && { before }) }),
  )
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const { items } = page.output
  const films = items.flatMap(filmsOf)
  const targets = items.map(targetOf)
  const [cards, counts] = await Promise.all([
    tileMetaById(engine, films, viewer),
    countsOf(engine, targets, viewer),
  ])
  return {
    next: page.output.next,
    items: items.map((item): FeedCard => {
      const posterOf = (film = '') => cards.get(film)?.poster ?? null
      const poster = posterOf(filmsOf(item)[0])
      const target = targetOf(item)
      const count = counts.get(target)
      const extra = { target, poster, ...(count && { counts: count }) }
      switch (item.kind) {
        case 'list':
          return {
            ...item,
            list: {
              ...item.list,
              preview: item.list.preview.map((film) => ({
                ...film,
                poster: posterOf(film.film),
              })),
            },
            ...extra,
          }
        case 'block':
          return { ...item, watches: item.watches.map(cardOf(cards)), ...extra }
        default:
          return { ...item, watch: titled(cards)(item.watch), ...extra }
      }
    }),
  }
}

/** The Feed for the app. */
export const appFeedPage = (viewer: string, before?: string) =>
  feedPage(appEngine(), viewer, before)

// The Histórico (#1743, map #1740): a page of a Pessoa's watches as the viewer sees them (`history`), each with its film's
// poster, for `/historico` and the Perfil; and the one form route (`HISTORY_SEND_PATH`) that edits or removes one of hers.
// An app watch is a `pessoa` edit of her Já visto (`People`); a Diário entry became one (#1744). A watch her connected Trakt
// gave is a `traktWatchEdit` or `traktWatchRemove` (#1745), which also go to Trakt; a Sessão's watch only takes "só eu"
// (`sessionWatchPrivacy`, map #1740); another import's watch is not hers to change here. Server only.

/** A watch with its film's poster. */
export type HistoryCard = HistoryItem & { poster: string | null }

export type HistoryScreenPage = {
  series?: readonly HistorySeries[]
  items: readonly HistoryCard[]
  /** How many watches the viewer sees in all. */
  total: number
  /** What she saw, counted as the viewer may see it. */
  counts: SeenCounts
  /** The kinds worth offering over the whole Diário (#3189). */
  kinds: HistoryPage['kinds']
  /** The `before` of the next page; null on the last. */
  next: string | null
}

/** How many entries a page of the Diário brings: a few screens of posters, on every client. */
const DIARY_PAGE = 60

/** A page of the Diário of `person` after `before`, as `viewer` sees it (`as` her follower on her own, #1683);
 * `'unknown'` where she has no Perfil for him, null when the engine cannot run (logged). */
export async function historyPage(
  engine: Engine,
  person: string,
  viewer: string | null,
  before?: string,
  as: ViewAs = 'self',
  personal = false,
  kinds?: KindSides,
): Promise<HistoryScreenPage | 'unknown' | null> {
  const page = await engine.run(
    history({
      person,
      viewer,
      limit: DIARY_PAGE,
      ...(as === 'follower' && { as }),
      ...(before !== undefined && { before }),
      ...(kinds && { kinds }),
    }),
  )
  if (page.exitCode !== 0) {
    if (page.output.error.code === 'not_found') return 'unknown'
    logEngineError(page)
    return null
  }
  const series =
    personal && person === viewer && as === 'self' && !before
      ? await engine.run(episodeHistory(person))
      : undefined
  if (series && series.exitCode !== 0) {
    logEngineError(series)
    return null
  }
  const films = [...new Set(page.output.items.map((item) => item.film))]
  const covers =
    films.length === 0
      ? null
      : await engine.run(filmCovers({ films })).then((outcome) => {
          if (outcome.exitCode === 0) return outcome.output
          logEngineError(outcome)
          return null
        })
  return {
    ...(series && { series: series.output }),
    items: page.output.items.map((item) => ({
      ...item,
      poster: covers?.[item.film] ?? null,
    })),
    total: page.output.total,
    counts: page.output.counts,
    kinds: page.output.kinds,
    next: page.output.next,
  }
}

/** The `pessoa` action an edit or a removal of an app watch is. */
function appAction(post: HistoryPost): PersonAction {
  if (post.kind === 'remove')
    return { kind: 'remove', what: 'seen', id: post.id }
  const { fields } = post
  return {
    kind: 'edit',
    what: 'seen',
    id: post.id,
    rating: fields.rating === null ? null : `${fields.rating}/10`,
    ...(fields.watched !== undefined && { watched: fields.watched }),
    rewatch: fields.rewatch,
    text: fields.text,
    spoiler: fields.spoiler,
    private: fields.private,
  }
}

/** Edits or removes a watch her connected Trakt gave, here and there. */
export type TraktWatches = {
  write: (post: HistoryPost, owner: Owner) => Promise<Outcome<TraktWatchResult>>
}

export function traktWatchesFromEngine(engine: Engine): TraktWatches {
  return {
    write: (post, owner) => {
      const by = {
        person: owner.person,
        id: post.id,
        author: { name: owner.name, email: owner.email },
      }
      if (post.kind === 'remove')
        return engine.run(traktWatchRemove(by), { owner: owner.person })
      const { watched, rating } = post.fields
      return engine.run(
        traktWatchEdit({
          ...by,
          rating,
          // A Trakt play always has a day: "não lembro" keeps it.
          ...(typeof watched === 'string' && { watched }),
        }),
        { owner: owner.person },
      )
    },
  }
}

/** Marks her watch of a Sessão "só eu", or public again. */
export type SessionWatches = {
  setPrivate: (
    id: string,
    hidden: boolean,
    owner: Owner,
  ) => Promise<Outcome<unknown>>
}

export function sessionWatchesFromEngine(engine: Engine): SessionWatches {
  return {
    setPrivate: (id, hidden, owner) =>
      engine.run(
        sessionWatchPrivacy({
          person: owner.person,
          id,
          private: hidden,
          author: { name: owner.name, email: owner.email },
        }),
        { owner: owner.person },
      ),
  }
}

/** Why a change kept here did not reach Trakt, if it did not. */
const warningOf = (outcome: Outcome<unknown>): HistoryWarning | null => {
  if (outcome.exitCode !== 0) return null
  const result = outcome.output as Partial<TraktWatchResult>
  if (result.warnings === undefined || result.warnings.length === 0) return null
  return result.warnings.some((w) => w.includes('reconecte'))
    ? 'reconectar'
    : 'trakt'
}

/** Runs the post as the logged-in Dono on her own watch. */
function write(
  post: HistoryPost,
  owner: Owner,
  people: People,
  trakt: TraktWatches,
  sessions: SessionWatches,
): Promise<Outcome<unknown>> {
  if (post.origin === 'trakt') return trakt.write(post, owner)
  // A Sessão's watch is never removed here: the form has no Apagar.
  if (post.origin === 'sessao' && post.kind === 'edit')
    return sessions.setPrivate(post.id, post.fields.private, owner)
  return people.act(owner.person, appAction(post), owner)
}

function feedRefusalOf(outcome: { output: ErrorOutput }): HistoryRefusal {
  const { code } = outcome.output.error
  if (code === 'invalid_usage') return 'pedido'
  if (code === 'not_found' || code.startsWith('unknown_')) return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

const DONE: Record<HistoryPost['kind'], HistoryNotice> = {
  edit: 'editado',
  remove: 'apagado',
}

const feedBack = (params: Record<string, string>): Result =>
  destination(`${HISTORY_PATH}?${new URLSearchParams(params).toString()}`)

/** `POST /historico/enviar`: edits or removes a watch of the logged-in Dono's Diário, and goes back to it saying what it
 * did (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this site: the page gate does not cover this route. */
export async function historyAction(
  request: HistoryCommand,
  owner: Owner | null,
  people: People,
  trakt: TraktWatches,
  sessions: SessionWatches,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  return feedBack(
    await runHistory(request.data, poster, people, trakt, sessions),
  )
}

/** What a post did to her Diário, or why not. */
type HistoryAnswer =
  | { erro: HistoryRefusal }
  | { feito: HistoryNotice; aviso?: HistoryWarning }

async function runHistory(
  data: HistoryInput,
  poster: Owner,
  people: People,
  trakt: TraktWatches,
  sessions: SessionWatches,
): Promise<HistoryAnswer> {
  const post = parseHistoryForm(data)
  if (post === null) return { erro: 'pedido' }
  const outcome = await write(post, poster, people, trakt, sessions)
  if (outcome.exitCode !== 0)
    return { erro: feedRefusalOf(outcome as { output: ErrorOutput }) }
  const warning = post.origin === 'trakt' ? warningOf(outcome) : null
  return { feito: DONE[post.kind], ...(warning !== null && { aviso: warning }) }
}

/** The same post from the phone, as her Conta, or from the Casa's TV, as its profile (#2983). */
export const writeDiary = (engine: Engine, data: HistoryInput, poster: Owner) =>
  runHistory(
    data,
    poster,
    peopleFromEngine(engine),
    traktWatchesFromEngine(engine),
    sessionWatchesFromEngine(engine),
  )

export async function appRemoveEpisode(owner: Owner, episode: string) {
  const { person, name, email } = owner
  const result = await appEngine().run(
    correctEpisode({ person, episode, author: { name, email } }),
    as(owner),
  )
  return result.exitCode === 0
}

/** A page of the Diário for the app. */
export const appHistoryPage = (
  person: string,
  viewer: string | null,
  before?: string,
  as: ViewAs = 'self',
  personal = false,
  kinds?: KindSides,
) => historyPage(appEngine(), person, viewer, before, as, personal, kinds)

/** The form route for the app: the logged-in Dono, the process's engine. */
export const serveHistory = async (request: HistoryCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  const engine = appEngine()
  return historyAction(
    request,
    owner,
    peopleFromEngine(engine),
    traktWatchesFromEngine(engine),
    sessionWatchesFromEngine(engine),
    origin,
  )
}

// The Resenhas tab of Amigos (#1680, map #1676): the public watches with what she thought (a Diário entry's Resenha before
// #1744), from anyone whose Perfil she sees (`publicWriteups`, #1679), "Populares da semana" first. Each comes as a Feed
// card, with the poster of its film, the reader's title and its Curtidas and comments, so the tab looks like
// the Feed. Server only.

/** A watch with what she thought as the Feed shows a watch, and whether it is among "Populares da semana". */
export type WriteupCard = Extract<FeedCard, { kind: 'watch' }> & {
  popular: boolean
}

export type WriteupsScreenPage = {
  items: readonly WriteupCard[]
  /** The `cursor` of the next page; null on the last. */
  next: string | null
}

/** A page of the Resenhas `viewer` sees after `cursor`; null when the
 * engine cannot run. */
export async function writeupsPage(
  engine: Engine,
  viewer: string,
  cursor?: string,
  limit = PUBLIC_REVIEWS_PAGE_SIZE,
): Promise<WriteupsScreenPage | null> {
  const page = await engine.run(
    publicWriteups({ viewer, limit, ...(cursor !== undefined && { cursor }) }),
  )
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const cards = await cardsById(
    engine,
    page.output.items.map((item) => item.entry.film),
    viewer,
  )
  return {
    next: page.output.next,
    items: page.output.items.map((item): WriteupCard => {
      const { entry } = item
      const card = cards.get(entry.film)
      return {
        kind: 'watch',
        at: item.at,
        person: item.person,
        watch: {
          id: entry.id,
          film: entry.film,
          title: card?.title ?? entry.title,
          secondTitle: card?.secondTitle,
          originalTitle: null,
          year: entry.year,
          kind: entry.kind,
          day: entry.watched,
          recorded: item.at,
          source: { kind: 'app', name: 'filmes', session: null },
          rating: entry.rating,
          text: entry.writeup,
          spoiler: entry.spoiler,
          rewatch: entry.rewatched,
          target: entry.target,
        },
        target: entry.target,
        poster: card?.poster ?? null,
        counts: {
          hearts: item.hearts,
          comments: item.comments,
          // No one hearts her own.
          ...(item.person.handle !== viewer && { hearted: item.hearted }),
        },
        popular: item.popular,
      }
    }),
  }
}

/** The Resenhas for the app. */
export const appWriteupsPage = (viewer: string, cursor?: string) =>
  writeupsPage(appEngine(), viewer, cursor)

/** The Resenhas of title `id` (#3832) after `cursor`, for whoever reads its
 * page; null when the engine failed (logged). */
export const titleWriteupsAfter = (
  engine: Engine,
  id: string,
  viewer: string | null,
  cursor?: string,
) =>
  titleWriteupsPage(engine, id, viewer, {
    log: logEngineError,
    ...(cursor !== undefined && { cursor }),
  })

/** The same, for the site. */
export const appTitleWriteups = (
  id: string,
  viewer: string | null,
  cursor?: string,
) => titleWriteupsAfter(appEngine(), id, viewer, cursor)

/** The reviews from Trakt of title `id` (#3833), for the site; null when
 * there is nothing to read. */
export const appOutsideReviews = async (id: string, viewer: string | null) => {
  const log = logEngineError
  const reviews = await outsideReviewViews(appEngine(), id, viewer, { log })
  return reviews === 'unknown' ? null : reviews
}

/** The Notícias of film `id` (#3850), for the site: null when the engine
 * failed (logged). A crawler, which never logs in, gets none (#4537): the
 * Guardian answers 500 requests a day. */
export const appTitleNews = async (
  id: string,
  viewer: string | null,
  userAgent: string,
) => {
  if (viewer === null && (!userAgent || isCrawler(userAgent))) return []
  const news = await newsOf(appEngine(), id, viewer, { log: logEngineError })
  return news === 'unknown' ? null : news
}

// Curtidas and Comentários públicos (#602, map #459): what a page shows of an item (`socialCounts`, `publicComments`,
// whose the item is) and the one form route that hearts, comments, edits and removes, as the logged-in Pessoa
// (`heart`, `unheart`, `comment`, `commentEdit`, `commentRemove`). The engine decides who may: a public item she
// sees, never a heart on her own, an edit by the comment's author only, a removal by it or by the item's author.
// Server only.

/** What the page shows under an item: its Curtidas and comments as the
 * viewer sees them, and who may do what with them. */
export type ReactionsData = {
  readonly target: string
  /** The slug of the item's author, who removes any comment on it. */
  readonly owner: string
  /** Her slug, or null for nobody logged in. */
  readonly viewer: string | null
  readonly hearts: number
  readonly hearted: boolean
  /** The comments she sees, on every page. */
  readonly total: number
  /** The first page of them, oldest first. */
  readonly comments: readonly PublicCommentJson[]
  readonly more: boolean
}

/** Nothing to show: an item gone in between, or an engine failure, which
 * goes to the log. */
const unread = (outcome: { output: ErrorOutput }) => {
  if (outcome.output.error.code !== 'not_found') logEngineError(outcome)
  return null
}

/** The item's Curtidas and comments for `viewer`; null when it is not
 * there for her, or the engine cannot run (logged). */
export async function reactionsOf(
  engine: Engine,
  target: string,
  viewer: string | null,
): Promise<ReactionsData | null> {
  const item = await engine.run(socialTarget(target))
  if (item.exitCode !== 0) {
    logEngineError(item)
    return null
  }
  if (item.output === null) return null
  const [counts, thread] = await Promise.all([
    engine.run(socialCounts({ targets: [target], viewer })),
    engine.run(publicComments({ target, viewer })),
  ])
  if (counts.exitCode !== 0) return unread(counts)
  if (thread.exitCode !== 0) return unread(thread)
  const [count] = counts.output
  return {
    target,
    owner: item.output.owner,
    viewer,
    hearts: count?.hearts ?? 0,
    hearted: count?.hearted ?? false,
    total: thread.output.total,
    comments: thread.output.comments,
    more: thread.output.more,
  }
}

export const feedRun = (engine: Engine, post: ReactionPost, owner: Owner) => {
  const author = { name: owner.name, email: owner.email }
  const options = { owner: owner.person }
  switch (post.kind) {
    case 'heart':
      return engine.run(heart({ target: post.target, author }), options)
    case 'unheart':
      return engine.run(unheart({ target: post.target, author }), options)
    case 'comment':
      return engine.run(
        comment({
          target: post.target,
          text: post.text,
          spoiler: post.spoiler,
          author,
        }),
        options,
      )
    case 'edit':
      return engine.run(
        commentEdit({
          id: post.id,
          text: post.text,
          spoiler: post.spoiler,
          author,
        }),
        options,
      )
    case 'remove':
      return engine.run(commentRemove({ id: post.id, author }), options)
  }
}

const ReactionsDONE: Partial<Record<ReactionPost['kind'], ReactionAnswer>> = {
  comment: 'comentado',
  edit: 'editado',
  remove: 'apagado',
}

function reactionsRefusalOf(outcome: { output: ErrorOutput }): ReactionAnswer {
  const { code, reason } = outcome.output.error
  if (reason === 'no_account') return 'conta'
  if (reason === 'text_required' || reason === 'text_too_long') return 'pedido'
  if (code === 'not_found' || code === 'invalid_usage') return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Where on the page the answer lands. */
const anchorOf = (post: ReactionPost) =>
  post.kind === 'heart' || post.kind === 'unheart' ? 'curtidas' : 'comentarios'

/** `POST /reacoes/enviar`: hearts, comments, edits or removes as the
 * logged-in Pessoa, and goes back to the page it came from saying what it
 * did or why not (`?reacao=`). A refused edit keeps its form open. Only a
 * form of this site, and nobody logged in goes to the login. */
async function reactionAction(
  request: ReactionsCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseReactionForm(request.data)
  if (post === null) return destination('/')
  const outcome = await feedRun(engine, post, poster)
  const at = anchorOf(post)
  if (outcome.exitCode !== 0) {
    const answer = reactionsRefusalOf(outcome)
    const editing =
      post.kind === 'edit' && answer !== 'alvo' ? post.id : undefined
    return destination(reactionsHref(post.back, { answer, editing, at }))
  }
  return destination(
    reactionsHref(post.back, { answer: ReactionsDONE[post.kind], at }),
  )
}

/** The episode has no social owner. Its comments carry their own hearts. */
export async function episodeCommentsPage(
  engine: Engine,
  owner: Owner,
  input: Omit<import('#/content/episode-comments').EpisodeThread, 'viewer'>,
): Promise<EpisodeConversation | 'unknown' | null> {
  const result = await engine.run(
    publicComments({ ...input, viewer: owner.person }),
  )
  if (result.exitCode !== 0) {
    if (result.output.error.code === 'not_found') return 'unknown'
    logEngineError(result)
    return null
  }
  const { watched } = result.output
  return watched === undefined
    ? 'unknown'
    : { ...result.output, watched, admin: owner.admin }
}

export async function appEpisodeComments(
  input: import('#/content/episode-comments').EpisodeThread,
  owner: Owner,
) {
  const view = await episodeCommentsPage(appEngine(), owner, input)
  return view === 'unknown' ? null : view
}

/** The item's Curtidas and comments for the app. */
export const appReactions = (target: string, viewer: string | null) =>
  reactionsOf(appEngine(), target, viewer)

/** The form route for the app: the logged-in Pessoa, the process's engine. */
export const serveReactions = async (request: ReactionsCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return reactionAction(request, owner, appEngine(), origin)
}

// The Lista da Casa (#502) in the app: its section on the Casa's page; the "Queremos ver" of each Cartaz
// card; and the posts that put a film on it or take it off. A Dono posts
// as herself; a Presente posts from the Link da Sessão
// (`household-list.ts`). Server only.

const failed = (outcome: Outcome<unknown>): null => {
  if (outcome.exitCode !== 0) logEngineError(outcome)
  return null
}

/** What the Queremos ver search says beside each film members saw
 * (#1104): "vocês viram em 8 dez 2026", "Iara viu em ...". Empty when
 * nobody saw them or the engine cannot say. */
async function householdSeenLines(
  engine: Engine,
  household: string,
  films: readonly string[],
  owner: Owner,
): Promise<Record<string, string>> {
  const seen = await engine.run(householdSeen({ household, films }), {
    owner: owner.person,
  })
  if (seen.exitCode !== 0) {
    if (seen.output.error.code !== 'unknown_household') failed(seen)
    return {}
  }
  const { members } = seen.output
  return Object.fromEntries(
    Object.entries(seen.output.films).map(([film, by]) => {
      const date = shortDate(
        by
          .map((p) => p.date)
          .toSorted()
          .at(-1) ?? '',
      )
      const everyone = members.length > 1 && by.length === members.length
      const names = by.map((p) => (p.person === owner.person ? null : p.name))
      return [film, WANTED_COPY.seen(everyone ? 'all' : names, date)]
    }),
  )
}

/** The lists a Cartaz card toggles, for the Dono: the Session's Casa's
 * when it has one she is in, else each of her Casas'. Empty when she is in
 * none, or the engine cannot run. */
export async function cartazWanted(
  engine: Engine,
  owner: Pick<Owner, 'person'>,
  household: string | null,
): Promise<WantedList[]> {
  const as = { owner: owner.person }
  const mine = await engine.run(listHouseholds({}), as)
  if (mine.exitCode !== 0) return failed(mine) ?? []
  const casas = mine.output.households.filter(
    (h) => household === null || h.household === household,
  )
  const loaded = await Promise.all(
    casas.map(async (h) => ({
      h,
      list: await engine.run(readHouseholdList({ household: h.household }), as),
    })),
  )
  const lists: WantedList[] = []
  for (const { h, list } of loaded) {
    if (list.exitCode !== 0) return failed(list) ?? []
    lists.push({
      household: h.household,
      name: h.name,
      films: list.output.films.map((f) => f.film),
    })
  }
  return lists
}

/** Puts the film on the list or takes it off, by `person` or the Dono. */
const changeList = (
  engine: Engine,
  household: string,
  form: HouseholdListForm,
  owner: string,
  person?: string,
) => {
  const input = {
    household,
    film: form.film,
    ...(person !== undefined && { person }),
  }
  return engine.run(
    form.add ? addToHouseholdList(input) : removeFromHouseholdList(input),
    { owner },
  )
}

/** `POST /casas/<slug>/lista`: puts the form's film on the Casa's list or
 * takes it off, as the logged-in Dono, and goes back to `volta` or the
 * Casa's page (`?lista=posto|tirado`); a failure goes to the Casa's page,
 * which says so (`?lista=falha`, or `filme` with no film picked). A Casa she cannot
 * see goes to the list of Casas, as its other forms. */
export async function householdListAction(
  request: HouseholdListCommand,
  household: string,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = householdPath(household)
  const posted = request.data
  const form = parseHouseholdListForm(posted)
  if (form === null)
    return destination(
      `${page}?lista=${noFilmPicked(posted) ? 'filme' : 'falha'}`,
    )
  const done = await changeList(engine, household, form, poster.person)
  if (done.exitCode !== 0) {
    if (done.output.error.code === 'unknown_household')
      return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
    logEngineError(done)
    return destination(`${page}?lista=falha`)
  }
  return destination(
    form.back ?? `${page}?lista=${form.add ? 'posto' : 'tirado'}`,
  )
}

// --- the app's ---------------------------------------------------------------

export const appHouseholdSeenLines = (
  household: string,
  films: readonly string[],
  owner: Owner,
) => householdSeenLines(appEngine(), household, films, owner)

export const serveHouseholdList = async (
  request: HouseholdListCommand,
  household: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return householdListAction(request, household, owner, appEngine(), origin)
}

// "Queremos ver" on the Link da Sessão (#502): a Presente of the Session's Casa puts a film on the Lista da Casa, or
// takes it off, from the film sheet. The post revalidates the link (`resolveSessionLink`) and takes the Session, the
// Presente and the Casa from it, never from the form; the Session's Dono signs the change (ADR 0005). Server only.

/** `POST /participar/lista`: changes the list as the link's Presente and
 * goes back to `volta`, else the link's film list; `lista=falha` after it
 * when the engine refused. A link that no longer opens, or a Presente not
 * in the Session's Casa, goes to `/participar`. */
export async function linkListAction(
  request: LinkListCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
  viewer: string | null,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session?.trim() || undefined,
    chave: form.token?.trim() || undefined,
    presente: form.person?.trim() || undefined,
  })
  const link = await resolveSessionLink(search, engine, database, viewer)
  if (!link?.selected || !link.wanted || !search.chave)
    return destination('/participar')
  const home = sessionLinkPath(link.session, search.chave, link.selected.person)
  const asked = parseHouseholdListForm(form)
  const back = asked?.back ?? home
  if (asked === null) return destination(`${home}&lista=falha`)
  const done = await changeList(
    engine,
    link.wanted.list.household,
    asked,
    link.wanted.signer,
    link.selected.person,
  )
  if (done.exitCode === 0) return destination(back)
  logEngineError(done)
  return destination(`${home}&lista=falha`)
}

/** The route's, for the app. */
export const serveLinkList = async (request: LinkListCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return linkListAction(
    request,
    appEngine(),
    serverEnv().AUTH_DATABASE_PATH,
    origin,
    owner?.person ?? null,
  )
}

// The Progresso da Casa in the app (#526): the "Continuar assistindo" of a Casa's page, each show with the Casa's
// next episode, the episodes its marking sheet offers and the cover; and `POST /casas/<slug>/series`, where "Vimos",
// the sheet and the undo post. A marking there is "pela Casa": the engine marks each member too. Each write is signed
// by the Dono who posted. Server only.

/** The Casa's shows: in progress (the latest first) and finished. */
export type HouseholdShowsView = {
  household: string
  watching: WatchingShow[]
  finished: ShowEntry[]
}

/** What the section and the forms need from the engine, as the Dono. */
interface HouseholdShelf {
  progress(household: string): Promise<Outcome<HouseholdProgressResult>>
  episodes(show: string): Promise<Outcome<ShowEpisodesResult>>
  covers(ids: readonly string[]): Promise<Record<string, string | null>>
  mark(input: {
    household: string
    show: string
    upTo: string
    date?: string
  }): Promise<Outcome<Pick<MarkHouseholdEpisodesResult, 'marked'>>>
  unmark(input: {
    household: string
    show: string
    episodes: string[]
  }): Promise<Outcome<unknown>>
  /** Today, for "Vimos"; null when the engine cannot say ("sem data"). */
  today(): Promise<string | null>
}

/** The Casa's shows, or null when the engine cannot say (the page does
 * without the section). */
async function householdShowsOf(
  household: string,
  shelf: HouseholdShelf,
): Promise<HouseholdShowsView | null> {
  const read = await shelf.progress(household)
  if (read.exitCode !== 0) {
    // A Casa she is not in is the page's 404: nothing to log.
    if (read.output.error.code !== 'unknown_household') logEngineError(read)
    return null
  }
  const { shows, finished } = read.output
  const [covers, episodes] = await Promise.all([
    shelf.covers([...shows, ...finished].map((s) => s.show)),
    Promise.all(shows.map((s) => shelf.episodes(s.show))),
  ])
  const entry = (s: {
    show: string
    title: string
    secondTitle?: string
    last: EpisodeJson
  }) => ({
    show: s.show,
    title: s.title,
    secondTitle: s.secondTitle,
    cover: covers[s.show] ?? null,
    last: s.last,
  })
  return {
    household: read.output.household,
    watching: shows.flatMap((s, i) => {
      if (s.next === null) return []
      const list = episodes[i]
      return [
        {
          ...entry(s),
          next: s.next,
          // Without the list, the sheet offers the next episode alone.
          episodes: list?.exitCode === 0 ? [...list.output.episodes] : [s.next],
        },
      ]
    }),
    finished: finished.map(entry),
  }
}

/** Runs the form's marking "pela Casa" and says what happened; null when
 * the Casa is not hers. */
async function act(
  household: string,
  marking: ShowMarking,
  shelf: HouseholdShelf,
): Promise<ShowDone | null> {
  const refused = (done: Outcome<unknown>): ShowDone | null => {
    if (done.exitCode === 0) return null
    if (done.output.error.code === 'unknown_household') return null
    logEngineError(done)
    return { kind: 'refused', show: marking.show }
  }
  if (marking.kind === 'mark') {
    const date = marking.now ? await shelf.today() : null
    const done = await shelf.mark({
      household,
      show: marking.show,
      upTo: marking.upTo,
      ...(date !== null && { date }),
    })
    if (done.exitCode !== 0) return refused(done)
    return {
      kind: 'marked',
      show: marking.show,
      episodes: done.output.marked.map((e) => e.episode),
    }
  }
  const done = await shelf.unmark({
    household,
    show: marking.show,
    episodes: marking.episodes,
  })
  return done.exitCode !== 0
    ? refused(done)
    : { kind: 'undone', show: marking.show }
}

/** `POST /casas/<slug>/series`: marks the Casa's episodes (or undoes a
 * marking) as the logged-in Dono and goes back to the Casa's page, saying
 * what happened. A Casa she cannot see goes to the list of Casas, as the
 * Casa's other forms. Only a Dono, and only a form of this site. */
async function householdShowAction(
  request: HouseholdShowsCommand,
  household: string,
  owner: Owner | null,
  shelf: HouseholdShelf,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = householdPath(household)
  const marking = parseShowMarking(request.data)
  if (marking === null) return destination(page)
  const done = await act(household, marking, shelf)
  if (done === null) return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  const query = new URLSearchParams(showDoneQuery(done))
  return destination(`${page}?${query.toString()}#${HOUSEHOLD_SHOWS_ANCHOR}`)
}

// --- the app's ---------------------------------------------------------------

function householdShelfFromEngine(
  engine: Engine,
  owner: string,
): HouseholdShelf {
  const as = { owner }
  return {
    progress: (household) => engine.run(householdProgress({ household }), as),
    episodes: (show) =>
      engine.run(
        showEpisodes({ show, viewer: { person: owner }, airDates: true }),
      ),
    covers: async (ids) => {
      const read = await engine.run(filmCovers({ films: ids }))
      return read.exitCode === 0 ? read.output : {}
    },
    mark: (input) => engine.run(markHouseholdEpisodes(input), as),
    unmark: (input) => engine.run(unmarkHouseholdEpisodes(input), as),
    today: async () => {
      const read = await engine.run(requestToday)
      return read.exitCode === 0 ? read.output : null
    },
  }
}

/** The Casa's shows for the app, as the Dono sees them. */
export const appHouseholdShows = (household: string, owner: Owner) =>
  householdShowsOf(
    household,
    householdShelfFromEngine(appEngine(), owner.person),
  )

/** The marking route for the app: the logged-in Dono, the process's
 * engine. */
export const serveHouseholdShows = async (
  request: HouseholdShowsCommand,
  household: string,
) => {
  const { owner, origin } = await actingIdentity(request.http)
  return householdShowAction(
    request,
    household,
    owner,
    householdShelfFromEngine(appEngine(), owner?.person ?? ''),
    origin,
  )
}
