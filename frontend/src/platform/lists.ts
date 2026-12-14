import { type Result, authorize, identity, isResult, destination, failureOf, rejected } from './form-post'
import {
  filmCovers,
  listClone,
  listCreate,
  listDelete,
  listEdit,
  listGet,
  listsOf,
  publicProfile,
  type Engine,
  type ErrorOutput,
  type FilmListJson,
  followSuggestions,
  searchProfiles,
  type FollowSuggestion,
  type Outcome,
  type ProfileMatch,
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
  DIARY_PAGE_SIZE,
  diaryEntry,
  diaryList,
  profileWatched,
  setProfilePublic,
  setShowWatched,
  socialCounts,
  type DiaryEntryJson,
  type DiaryList,
  type FavoriteJson,
  type ViewAs,
  diaryAdd,
  diaryEdit,
  diaryRemove,
  type DiaryRemoveResult,
  feed,
  FEED_PAGE_SIZE,
  feedWatched,
  filmTileMeta,
  watchedTarget,
  type FeedItem,
  type FeedPerson,
  type FilmTileMeta,
  type WatchedMark,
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
  type HouseholdListFilm,
  householdProgress,
  markHouseholdEpisodes,
  requestToday,
  showEpisodes,
  unmarkHouseholdEpisodes,
  type EpisodeJson,
  type HouseholdProgressResult,
  type MarkHouseholdEpisodesResult,
  type ShowEpisodesResult,
} from '@filmes/engine'
import type {
  ListEdit,
  FollowCommand,
  ModerationActionCommand,
  ProfileSwitchCommand,
  ShowWatchedCommand,
  DiaryCommand,
  ReactionsCommand,
  HouseholdListCommand,
  LinkListCommand,
  HouseholdShowsCommand,
} from '#/content/lists'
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
  BLOCKED_PATH,
  FLAG_REASON_LABELS,
  moderationBack,
  parseModeration,
  type ModerationAction,
  type ModerationNotice,
  type ModerationRefusal,
  DIARY_PAGE_SIZE as FeedDIARY_PAGE_SIZE,
  parseDiaryForm,
  type DiaryNotice,
  type DiaryPost,
  type DiaryRefusal,
  parseReactionForm,
  reactionsHref,
  type ReactionAnswer,
  type ReactionPost,
  parseShowMarking,
  showDoneQuery,
  type ShowDone,
  type ShowMarking,
} from '#/content/person-action'
import { ACCOUNT_PAGE, DIARY_PATH, sessionLinkSearch, sessionLinkPath } from '#/content/paths'
import type { Rater } from './people'
import { cardsById, type WantedList, resolveSessionLink } from './session-link'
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
  list: FilmListJson
  /** Her name, as her Perfil says it. */
  name: string
  /** Each film's poster, or null. */
  covers: Record<string, string | null>
  viewer: ListViewer
}

/** As the logged-in Pessoa: her Conta, or the Dono's. */
const as = (owner: Owner) => ({ owner: owner.person })

/** Her Listas, the last edited first; null when the engine cannot run. A
 * Dono with no Perfil yet has none. */
export async function myLists(engine: Engine, owner: Owner): Promise<readonly FilmListJson[] | null> {
  const outcome = await engine.run(listsOf({ handle: owner.person, viewer: owner.person }), as(owner))
  if (outcome.exitCode === 0) return outcome.output.lists
  if (outcome.output.error.code === 'not_found') return []
  logEngineError(outcome)
  return null
}

/** Her Lista for the editor; `'unknown'` when it is not hers. */
export async function listEditor(engine: Engine, owner: Owner, id: string): Promise<FilmListJson | 'unknown' | null> {
  const outcome = await engine.run(listGet({ id, viewer: owner.person }), as(owner))
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'not_found') return 'unknown'
    logEngineError(outcome)
    return null
  }
  return outcome.output.owner === owner.person ? outcome.output : 'unknown'
}

/** The Lista at `handle`'s Perfil, as `viewer` sees it. */
export async function publicList(engine: Engine, handle: string, id: string, viewer: string | null): Promise<PublicList | 'unknown' | null> {
  const [profile, list] = await Promise.all([engine.run(publicProfile({ handle, viewer })), engine.run(listGet({ id, viewer }))])
  for (const outcome of [profile, list])
    if (outcome.exitCode !== 0) {
      if (outcome.output.error.code === 'not_found') return 'unknown'
      logEngineError(outcome)
      return null
    }
  if (profile.exitCode !== 0 || list.exitCode !== 0) return null
  if (list.output.owner !== profile.output.handle) return 'unknown'
  const covers = await engine.run(filmCovers({ films: list.output.items.map((i) => i.film) }))
  return {
    list: list.output,
    name: profile.output.name,
    covers: covers.exitCode === 0 ? covers.output : {},
    viewer: viewer === null ? 'visitor' : viewer === list.output.owner ? 'owner' : 'other',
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

const refused = (path: string, refusal: ListRefusal, hash = '') => destination(`${path}?erro=${refusal}${hash}`)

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
  const outcome = await engine.run(listCreate({ title: request.data.title.trim(), visibility: 'private' }), as(poster))
  if (outcome.exitCode !== 0) return refused(MY_LISTS, refusalOf(outcome))
  return destination(`${listEditorPath(outcome.output.id)}?feito=criada`)
}

export async function saveAction(request: Command<ListEdit>, owner: Owner | null, engine: Engine, origin: string | undefined): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const { query, ...list } = request.data
  const editor = listEditorPath(list.id)
  const outcome = await engine.run(listEdit({ ...list, description: list.description || null }), as(poster))
  if (outcome.exitCode !== 0) return refused(editor, refusalOf(outcome))
  if (query) return destination(`${editor}?buscar=${encodeURIComponent(query)}#adicionar`)
  return destination(`${editor}?feito=salva`)
}

/** "Excluir lista": hers, for good. */
async function removeAction(request: Command<{ id: string }>, owner: Owner | null, engine: Engine, origin: string | undefined): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const id = request.data.id
  const outcome = await engine.run(listDelete({ id }), as(poster))
  if (outcome.exitCode !== 0) return refused(listEditorPath(id), refusalOf(outcome))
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
  <T>(action: (request: Command<T>, owner: Owner | null, engine: Engine, origin: string | undefined) => Promise<Result>) =>
  async (request: Command<T>) => {
    const { owner, origin } = await identity(request.http)
    return action(request, owner, appEngine(), origin)
  }

export const serveCreate = serve(createAction)
export const serveSave = serve(saveAction)
export const serveRemove = serve(removeAction)
export const serveClone = serve(cloneAction)

/** Her Listas for the app. */
export const appMyLists = (owner: Owner) => myLists(appEngine(), owner)

/** Her editor for the app, with each film's poster (#1044): a row shows
 * it small beside the title. */
export async function appListEditor(owner: Owner, id: string) {
  const engine = appEngine()
  const list = await listEditor(engine, owner, id)
  if (list === null || list === 'unknown') return list
  const covers = await engine.run(filmCovers({ films: list.items.map((i) => i.film) }))
  return { list, covers: covers.exitCode === 0 ? covers.output : {} }
}

/** A public Lista for the app. */
export const appPublicList = (handle: string, id: string, viewer: string | null) => publicList(appEngine(), handle, id, viewer)

// The Diário page (#593): the logged-in Dono's entries, newest first, and the one form route (`DIARY_SEND_PATH`) that
// registers a film, edits an entry or removes one, as her own Pessoa (`diaryAdd`, `diaryEdit`, `diaryRemove`),
// signing the commit. Server only.

/** What the page and the form route need from the engine. */
interface Diaries {
  list(person: string, page: number): Promise<Outcome<DiaryList>>
  /** Acts on her Diário as the Dono `owner`, who signs the commit. */
  write(post: DiaryPost, owner: Rater): Promise<Outcome<DiaryEntryJson | DiaryRemoveResult>>
}

function diaryFromEngine(engine: Engine): Diaries {
  return {
    list: (person, page) =>
      engine.run(
        diaryList({
          handle: person,
          viewer: person,
          page,
          pageSize: FeedDIARY_PAGE_SIZE,
        }),
        { owner: person },
      ),
    write: (post, owner) => {
      const author = { name: owner.name, email: owner.email }
      const options = { owner: owner.person }
      switch (post.kind) {
        case 'add':
          return engine.run(diaryAdd({ film: post.film, ...post.fields, author }), options)
        case 'edit':
          return engine.run(diaryEdit({ id: post.id, ...post.fields, author }), options)
        case 'remove':
          return engine.run(diaryRemove({ id: post.id, author }), options)
      }
    },
  }
}

/** Her entries on `page`, or null when the engine cannot run (logged). */
async function myDiaryPage(owner: Pick<Rater, 'person'>, diaries: Diaries, page: number): Promise<DiaryList | null> {
  const list = await diaries.list(owner.person, page)
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return list.output
}

function feedRefusalOf(outcome: { output: ErrorOutput }): DiaryRefusal {
  const { code } = outcome.output.error
  if (code === 'invalid_usage') return 'pedido'
  if (code === 'unknown_target' || code === 'not_found') return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

const DONE: Record<DiaryPost['kind'], DiaryNotice> = {
  add: 'registrado',
  edit: 'editado',
  remove: 'apagado',
}

/** The page again, with `params` and the page she was on. */
function feedBack(params: Record<string, string>, page: number): Result {
  const query = new URLSearchParams(params)
  if (page > 1) query.set('pagina', String(page))
  return destination(`${DIARY_PATH}?${query.toString()}`)
}

/** Where a refused post goes back: the form with the film or the entry it
 * held, unless what it named is gone. */
function feedRefused(post: DiaryPost, why: DiaryRefusal): Result {
  const keep: Record<string, string> = { erro: why }
  if (why !== 'alvo' && post.kind === 'add') keep.filme = post.film
  if (why !== 'alvo' && post.kind === 'edit') keep.editar = post.id
  return feedBack(keep, post.page)
}

/** `POST /diario/enviar`: registers, edits or removes an entry of the
 * logged-in Dono's Diário, and goes back to the page saying what it did
 * (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this
 * site: the page gate does not cover this route. */
async function diaryAction(request: DiaryCommand, owner: Rater | null, diaries: Diaries, origin: string | undefined): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseDiaryForm(request.data)
  if (post === null) return feedBack({ erro: 'pedido' }, 1)
  const outcome = await diaries.write(post, poster)
  if (outcome.exitCode !== 0) return feedRefused(post, feedRefusalOf(outcome))
  return feedBack({ feito: DONE[post.kind] }, post.page)
}

const appDiaries = () => diaryFromEngine(appEngine())

/** Her Diário's `page`, for the logged-in Dono. */
export const appMyDiary = (owner: { person: string }, page: number) => myDiaryPage(owner, appDiaries(), page)

/** The form route for the app: the logged-in Dono, the process's engine. */
export const serveDiary = async (request: DiaryCommand) => {
  const { owner, origin } = await identity(request.http)
  return diaryAction(request, owner, appDiaries(), origin)
}

// The Feed page (#599, map #459): what the Pessoas she follows wrote in the Diário, the Listas they made or changed
// (`feed`, #598) and the films their Sessões chose (#1681, map #1676), each with the poster of its film (of a Lista,
// the first one's) and its Curtidas and comments (#1039); and under the timeline "Também viram" (`feedWatched`), what
// each of them watched without a day, a row of posters each. The engine already passed every item through the
// Visibilidade. Server only.

/** An item's Curtidas and comments, as the viewer sees them. */
export type FeedCounts = { readonly hearts: number; readonly comments: number }

/** An item with the poster of its film, the Catálogo's Portuguese title
 * when it has one, and its counts when they could be read. */
export type FeedCard = FeedItem & {
  poster: string | null
  counts?: FeedCounts
}

export type FeedScreenPage = {
  items: readonly FeedCard[]
  /** The `before` of the next page; null on the last. */
  next: string | null
}

/** The item a Curtida or a comment is about: a Sessão pick's is her
 * watched mark of the film (#1678). */
const targetOf = (item: FeedItem) =>
  item.kind === 'diary' ? `diary:${item.entry.id}` : item.kind === 'list' ? `list:${item.list.id}` : watchedTarget(item.person.handle, item.pick.film)

/** The counts of each item by target; none when the engine fails (logged),
 * the Feed showing without them. */
async function feedCountsOf(engine: Engine, targets: readonly string[], viewer: string): Promise<ReadonlyMap<string, FeedCounts>> {
  if (targets.length === 0) return new Map()
  const outcome = await engine.run(socialCounts({ targets: [...targets], viewer }))
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return new Map()
  }
  return new Map(outcome.output.map((c) => [c.target, { hearts: c.hearts, comments: c.comments }]))
}

const filmOf = (item: FeedItem) => (item.kind === 'diary' ? item.entry.film : item.kind === 'list' ? item.list.preview[0]?.film : item.pick.film)

async function tileMetaById(engine: Engine, ids: readonly string[]): Promise<ReadonlyMap<string, FilmTileMeta>> {
  if (ids.length === 0) return new Map()
  const tiles = await engine.run(filmTileMeta(ids))
  return new Map(tiles.exitCode === 0 ? tiles.output.map((t) => [t.id, t]) : [])
}

/** A page of `viewer`'s Feed after `before`; null when the engine cannot
 * run. */
async function feedPage(engine: Engine, viewer: string, before?: string, limit = FEED_PAGE_SIZE): Promise<FeedScreenPage | null> {
  const page = await engine.run(feed({ viewer, limit, ...(before !== undefined && { before }) }))
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const { items } = page.output
  const films = items.flatMap((item) => filmOf(item) ?? [])
  const [cards, counts] = await Promise.all([tileMetaById(engine, films), feedCountsOf(engine, items.map(targetOf), viewer)])
  return {
    next: page.output.next,
    items: items.map((item): FeedCard => {
      const film = filmOf(item)
      const card = film === undefined ? undefined : cards.get(film)
      const poster = card?.poster ?? null
      const count = counts.get(targetOf(item))
      const extra = { poster, ...(count && { counts: count }) }
      if (item.kind === 'list') return { ...item, ...extra }
      if (item.kind === 'session')
        return {
          ...item,
          pick: { ...item.pick, title: card?.title ?? item.pick.title },
          ...extra,
        }
      return {
        ...item,
        entry: { ...item.entry, title: card?.title ?? item.entry.title },
        ...extra,
      }
    }),
  }
}

/** A film of "Também viram" or of the Perfil's "Já viu": the mark, its
 * poster and, when someone reacted to it, its Curtidas and comments. */
export type WatchedCard = WatchedMark & {
  poster: string | null
  counts?: FeedCounts
}

/** One row of "Também viram": whose, her newest films and how many she
 * has in all. */
export type WatchedRow = {
  person: FeedPerson
  films: readonly WatchedCard[]
  total: number
}

/** Her marks with their posters and counts; without them where the engine
 * could not give them (logged). */
async function watchedCards(
  engine: Engine,
  marks: ReadonlyArray<{ handle: string; films: readonly WatchedMark[] }>,
  viewer: string | null,
): Promise<WatchedCard[][]> {
  const films = [...new Set(marks.flatMap((m) => m.films.map((f) => f.film)))]
  const targets = marks.flatMap((m) => m.films.map((f) => watchedTarget(m.handle, f.film)))
  const [covers, counts] = await Promise.all([
    films.length === 0
      ? null
      : engine.run(filmCovers({ films })).then((outcome) => {
          if (outcome.exitCode === 0) return outcome.output
          logEngineError(outcome)
          return null
        }),
    viewer === null ? new Map<string, FeedCounts>() : feedCountsOf(engine, targets, viewer),
  ])
  return marks.map((m) =>
    m.films.map((film): WatchedCard => {
      const count = counts.get(watchedTarget(m.handle, film.film))
      return {
        ...film,
        poster: covers?.[film.film] ?? null,
        ...(count &&
          (count.hearts > 0 || count.comments > 0) && {
            counts: count,
          }),
      }
    }),
  )
}

/** The first rows of `viewer`'s "Também viram"; none when the engine
 * cannot run (logged), the Feed showing without them. */
async function watchedRows(engine: Engine, viewer: string): Promise<WatchedRow[]> {
  const page = await engine.run(feedWatched({ viewer }))
  if (page.exitCode !== 0) {
    logEngineError(page)
    return []
  }
  const { rows } = page.output
  const cards = await watchedCards(
    engine,
    rows.map((row) => ({ handle: row.person.handle, films: row.films })),
    viewer,
  )
  return rows.map((row, at) => ({
    person: row.person,
    films: cards[at] ?? [],
    total: row.total,
  }))
}

/** The Feed for the app. */
export const appFeedPage = (viewer: string, before?: string) => feedPage(appEngine(), viewer, before)

/** "Também viram" for the app. */
export const appWatchedRows = (viewer: string) => watchedRows(appEngine(), viewer)

// The Resenhas tab of Amigos (#1680, map #1676): the public entries of the Diário with a Resenha, from anyone whose
// Perfil she sees (`publicWriteups`, #1679), "Populares da semana" first. Each comes as a Feed card, with the poster
// of its film, the Catálogo's Portuguese title and its Curtidas and comments, so the tab looks like the Feed. Server
// only.

/** An entry with a Resenha as the Feed shows an entry, and whether it is
 * among "Populares da semana". */
export type WriteupCard = Extract<FeedCard, { kind: 'diary' }> & {
  popular: boolean
}

export type WriteupsScreenPage = {
  items: readonly WriteupCard[]
  /** The `cursor` of the next page; null on the last. */
  next: string | null
}

/** A page of the Resenhas `viewer` sees after `cursor`; null when the
 * engine cannot run. */
async function writeupsPage(engine: Engine, viewer: string, cursor?: string, limit = PUBLIC_REVIEWS_PAGE_SIZE): Promise<WriteupsScreenPage | null> {
  const page = await engine.run(publicWriteups({ viewer, limit, ...(cursor !== undefined && { cursor }) }))
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const cards = await cardsById(
    engine,
    page.output.items.map((item) => item.entry.film),
  )
  return {
    next: page.output.next,
    items: page.output.items.map((item): WriteupCard => {
      const card = cards.get(item.entry.film)
      return {
        kind: 'diary',
        at: item.at,
        person: item.person,
        entry: { ...item.entry, title: card?.title ?? item.entry.title },
        poster: card?.poster ?? null,
        counts: { hearts: item.hearts, comments: item.comments },
        popular: item.popular,
      }
    }),
  }
}

/** The Resenhas for the app. */
export const appWriteupsPage = (viewer: string, cursor?: string) => writeupsPage(appEngine(), viewer, cursor)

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
async function reactionsOf(engine: Engine, target: string, viewer: string | null): Promise<ReactionsData | null> {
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

const feedRun = (engine: Engine, post: ReactionPost, owner: Owner) => {
  const author = { name: owner.name, email: owner.email }
  const options = { owner: owner.person }
  switch (post.kind) {
    case 'heart':
      return engine.run(heart({ target: post.target, author }), options)
    case 'unheart':
      return engine.run(unheart({ target: post.target, author }), options)
    case 'comment':
      return engine.run(comment({ target: post.target, text: post.text, author }), options)
    case 'edit':
      return engine.run(commentEdit({ id: post.id, text: post.text, author }), options)
    case 'remove':
      return engine.run(commentRemove({ id: post.id, author }), options)
  }
}

const REACTION_NOTICES: Partial<Record<ReactionPost['kind'], ReactionAnswer>> = {
  comment: 'comentado',
  edit: 'editado',
  remove: 'apagado',
}

function feedFeedRefusalOf(outcome: { output: ErrorOutput }): ReactionAnswer {
  const { code, reason } = outcome.output.error
  if (reason === 'no_account') return 'conta'
  if (reason === 'text_required' || reason === 'text_too_long') return 'pedido'
  if (code === 'not_found' || code === 'invalid_usage') return 'alvo'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Where on the page the answer lands. */
const anchorOf = (post: ReactionPost) => (post.kind === 'heart' || post.kind === 'unheart' ? 'curtidas' : 'comentarios')

/** `POST /reacoes/enviar`: hearts, comments, edits or removes as the
 * logged-in Pessoa, and goes back to the page it came from saying what it
 * did or why not (`?reacao=`). A refused edit keeps its form open. Only a
 * form of this site, and nobody logged in goes to the login. */
async function reactionAction(request: ReactionsCommand, owner: Owner | null, engine: Engine, origin: string | undefined): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseReactionForm(request.data)
  if (post === null) return destination('/')
  const outcome = await feedRun(engine, post, poster)
  const at = anchorOf(post)
  if (outcome.exitCode !== 0) {
    const answer = feedFeedRefusalOf(outcome)
    const editing = post.kind === 'edit' && answer !== 'alvo' ? post.id : undefined
    return destination(reactionsHref(post.back, { answer, editing, at }))
  }
  return destination(reactionsHref(post.back, { answer: REACTION_NOTICES[post.kind], at }))
}

/** The item's Curtidas and comments for the app. */
export const appReactions = (target: string, viewer: string | null) => reactionsOf(appEngine(), target, viewer)

/** The form route for the app: the logged-in Pessoa, the process's engine. */
export const serveReactions = async (request: ReactionsCommand) => {
  const { owner, origin } = await identity(request.http)
  return reactionAction(request, owner, appEngine(), origin)
}

// The people search of `/feed` (#929, map #919): the public Perfis whose name or handle has the text
// (`searchProfiles`) and the ones of the Pessoas she shared a Sessão or a Casa with (`followSuggestions`). The engine
// already passed both through the Visibilidade. Server only.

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
async function profileSearch(engine: Engine, viewer: string, query: string): Promise<ProfileSearchPage> {
  const options = { owner: viewer }
  const [found, suggested] = await Promise.all([
    query === '' ? null : engine.run(searchProfiles({ viewer, query }), options),
    engine.run(followSuggestions({ viewer }), options),
  ])
  return {
    query,
    results: listOf(found),
    suggestions: listOf(suggested),
  }
}

/** The search for the app. */
export const appProfileSearch = (viewer: string, query: string) => profileSearch(appEngine(), viewer, query)

// Seguir on the Perfil (#599, map #459): whether the logged-in Pessoa follows the one at `/u/<handle>`, the button's
// POST (`follow`, `unfollow`, #597) and the pages of who follows a Perfil and whom it follows. What the engine gives
// went through the Visibilidade: a closed Perfil, a Pessoa without her own Conta and an unknown handle are the same
// 404. Server only.

/** Whether `owner` follows the Perfil at `handle`; null where the button
 * has no place: no one logged in, her own Perfil, or a Pessoa who cannot
 * follow (no Conta of her own). */
async function followState(engine: Engine, handle: string, owner: Owner | null): Promise<{ following: boolean } | null> {
  if (owner === null || owner.person === handle) return null
  // Her own list, a page of 50 at a time, until the Perfil shows up.
  for (let page = 1; ; page++) {
    const list = await engine.run(following({ handle: owner.person, viewer: owner.person, page }), { owner: owner.person })
    if (list.exitCode !== 0) {
      if (list.output.error.code !== 'not_found') logEngineError(list)
      return null
    }
    if (list.output.people.some((p) => p.handle === handle)) return { following: true }
    if (!list.output.more) return { following: false }
  }
}

const back = (handle: string, notice: FollowNotice) => destination(`/u/${encodeURIComponent(handle)}?seguir=${notice}`)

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
  const outcome = await engine.run(action === 'seguir' ? follow(input) : unfollow(input), { owner: poster.person })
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
export const appFollowState = (handle: string, owner: Owner | null) => followState(appEngine(), handle, owner)

/** The follow lists for the app. */
export const appFollowListPage = (handle: string, viewer: string | null, side: FollowSide, page: number) =>
  followListPage(appEngine(), handle, viewer, side, page)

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
  flag(target: string, reason: FlagView['reason'], text: string | undefined): Promise<Done>
  block(handle: string): Promise<Done>
  unblock(handle: string): Promise<Done>
  queue(): Promise<Outcome<readonly FlagView[]>>
  dismiss(id: string): Promise<Done>
  hide(target: string, reason: string): Promise<Done>
  profileHide(handle: string, reason: string): Promise<Done>
  blocking(): Promise<Outcome<readonly BlockedPerson[]>>
  profile(handle: string, viewer: string | null): Promise<Outcome<PublicProfile>>
}

export function moderationFromEngine(engine: Engine): Moderation {
  return {
    flag: (target, reason, text) => engine.run(flag({ target, reason, ...(text && { text }) })),
    block: (handle) => engine.run(block({ handle })),
    unblock: (handle) => engine.run(unblock({ handle })),
    queue: () => engine.run(flagQueue({})),
    dismiss: (id) => engine.run(dismissFlag({ id })),
    hide: (target, reason) => engine.run(hide({ target, reason })),
    profileHide: (handle, reason) => engine.run(profileHide({ handle, reason })),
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
export async function flagsQueuePage(moderation: Moderation): Promise<readonly FlagView[] | null> {
  const outcome = await moderation.queue()
  if (outcome.exitCode !== 0 && outcome.output.error.reason === 'not_admin') return null
  return outputOf(outcome)
}

/** Her Bloqueados, by name; null when the engine cannot answer. */
const blockedPage = async (moderation: Moderation) => outputOf(await moderation.blocking())

/** The Perfil at `handle` as `viewer` sees it; null when she does not see
 * it (closed, hidden, blocked, unknown) or the engine cannot answer. */
async function moderatedProfilePage(moderation: Moderation, handle: string, viewer: string | null): Promise<PublicProfile | null> {
  const outcome = await moderation.profile(handle, viewer)
  if (outcome.exitCode !== 0 && outcome.output.error.code === 'not_found') return null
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
async function decide(moderation: Moderation, action: Extract<ModerationAction, { id: string }>): Promise<Done | 'gone'> {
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

async function run(moderation: Moderation, action: ModerationAction): Promise<Done | 'gone'> {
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
  if (('id' in action || action.kind === 'hide-target') && !poster.admin) return rejected('Só para admin', 403)
  const answer: Answer =
    action.kind === 'block' || action.kind === 'unblock'
      ? { to: BLOCKED, notice: NOTICES[action.kind] }
      : {
          to: back,
          notice: NOTICES[action.kind],
          // A comment's page lands back at its comments.
          ...('target' in action && action.target.startsWith('comment:') && { hash: '#comentarios' }),
        }
  const done = await run(moderation, action)
  if (done === 'gone') return destination(`${back}?moderacao-erro=sumiu`)
  if (done.exitCode !== 0) return destination(`${back}?moderacao-erro=${profileRefusalOf(done)}`)
  return destination(`${answer.to}?moderacao=${answer.notice}${answer.hash ?? ''}`)
}

// --- the app's -----------------------------------------------------------------

const appModeration = () => moderationFromEngine(appEngine())

/** The form's route for the app: the logged-in Dono, the process's engine. */
export const serveModerationAction = async (request: ModerationActionCommand) => {
  const { owner, origin } = await identity(request.http)
  return moderationAction(request, owner, appModeration(), origin)
}

/** The admins' queue for the app. */
export const appFlagsQueue = () => flagsQueuePage(appModeration())

/** Her Bloqueados for the app. */
export const appBlocked = () => blockedPage(appModeration())

/** A Perfil for the app, as `viewer` sees it. */
export const appProfile = (handle: string, viewer: string | null) => moderatedProfilePage(appModeration(), handle, viewer)

// The Perfil (#594, map #459): what `/u/<handle>` shows anyone, through the Visibilidade of the engine
// (`publicProfile`, `diaryList`), and the switch on Meu gosto that opens or closes hers (`setProfilePublic`). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are the same 404. Server only.

/** Her Perfil as `viewer` sees it; `'unknown'` where she has none for him,
 * null when the engine cannot run (logged). */
async function profileOf(engine: Engine, handle: string, viewer: string | null, as: ViewAs = 'self'): Promise<PublicProfile | 'unknown' | null> {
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
async function favoritesOf(engine: Engine, favorites: readonly FavoriteJson[]): Promise<ProfileFavorite[]> {
  if (favorites.length === 0) return []
  const covers = await engine.run(filmCovers({ films: favorites.map((f) => f.film) }))
  const posters = covers.exitCode === 0 ? covers.output : {}
  return favorites.map((f) => ({ ...f, poster: posters[f.film] ?? null }))
}

/** How many Curtidas and comments an entry has, as the viewer sees them. */
export type EntryCounts = { readonly hearts: number; readonly comments: number }

/** The counts of the page's public entries; none when the engine cannot
 * give them (logged), as the page still shows the entries. */
async function countsOf(engine: Engine, entries: readonly DiaryEntryJson[], viewer: string | null): Promise<Record<string, EntryCounts>> {
  const ids = entries.filter((e) => e.visibility === 'public').map((e) => e.id)
  if (ids.length === 0) return {}
  const outcome = await engine.run(socialCounts({ targets: ids.map((id) => `diary:${id}`), viewer }))
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return {}
  }
  return Object.fromEntries(outcome.output.map((c) => [c.target.slice('diary:'.length), { hearts: c.hearts, comments: c.comments }]))
}

/** A page of her Diário as `viewer` sees it, with how many pages there
 * are and the counts of each public entry (#895: the pages after the
 * first, as the Perfil scrolls). */
export type ProfileDiaryPage = { diary: ProfilePage['diary'] }

/** Her Diário's page as `diaryList` gave it, with how many pages there
 * are and the counts of its public entries; null when the engine could not
 * read it (logged). */
async function diaryOf(engine: Engine, diary: Outcome<DiaryList>, viewer: string | null, pageSize: number): Promise<ProfilePage['diary'] | null> {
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
  if (as === 'follower' && profile === 'unknown') return closedToFollowers(engine, handle, viewer)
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
async function closedToFollowers(engine: Engine, handle: string, viewer: string | null): Promise<ProfilePage | 'unknown' | null> {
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
  const read = await engine.run(diaryList({ handle, viewer, as, page, pageSize }))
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
async function diaryEntryPage(engine: Engine, handle: string, id: string, viewer: string | null): Promise<DiaryEntryPage | 'unknown' | null> {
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
    cover: covers.exitCode === 0 ? (covers.output[entry.output.film] ?? null) : null,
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
  const page = await engine.run(profileWatched({ handle, viewer, ...(after !== undefined && { after }) }))
  if (page.exitCode !== 0) {
    if (page.output.error.code === 'not_found') return 'unknown'
    logEngineError(page)
    return null
  }
  const [films] = await watchedCards(engine, [{ handle, films: page.output.films }], viewer)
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
  const outcome = await engine.run(publicProfile({ handle: owner.person, viewer: owner.person }), { owner: owner.person })
  if (outcome.exitCode !== 0) return null
  return {
    handle: outcome.output.handle,
    public: outcome.output.public,
    showWatched: outcome.output.showWatched ?? true,
  }
}

const profileBack = (notice: ProfileNotice) => destination(`${ACCOUNT_PAGE}?perfil=${notice}#perfil`)

/** The switch's POST: `publico=sim` opens her Perfil, `publico=nao` closes
 * it. Only her own: the engine refuses anyone else's. */
async function profileAction(request: ProfileSwitchCommand, owner: Owner | null, engine: Engine, origin: string | undefined): Promise<Result> {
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
async function showWatchedAction(request: ShowWatchedCommand, owner: Owner | null, engine: Engine, origin: string | undefined): Promise<Result> {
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
export const appProfileWatchedPage = (handle: string, viewer: string | null, after?: string) => profileWatchedPage(appEngine(), handle, viewer, after)

/** The switch's route for the app. */
export const serveProfileSwitch = async (request: ProfileSwitchCommand) => {
  const { owner, origin } = await identity(request.http)
  return profileAction(request, owner, appEngine(), origin)
}

/** `/u/<handle>` for the app, as the logged-in Pessoa sees it. */
export const appProfilePage = (handle: string, viewer: string | null, page: number, as: ViewAs = 'self') =>
  profilePage(appEngine(), handle, viewer, page, DIARY_PAGE_SIZE, as)

/** A page of the Perfil's Diário for the app. */
export const appProfileDiaryPage = (handle: string, viewer: string | null, page: number, as: ViewAs = 'self') =>
  profileDiaryPage(appEngine(), handle, viewer, page, DIARY_PAGE_SIZE, as)

/** `/u/<handle>/diario/<id>` for the app. */
export const appDiaryEntryPage = (handle: string, id: string, viewer: string | null) => diaryEntryPage(appEngine(), handle, id, viewer)

/** Meu gosto's switch for the app. */
export const appProfileSwitch = (owner: Owner) => profileSwitch(appEngine(), owner)

// The Lista da Casa (#502) in the app: its section on the Casa's page; the "Queremos ver" of each Cartaz
// card; and the posts that put a film on it or take it off. A Dono posts
// as herself; a Presente posts from the Link da Sessão
// (`household-list.ts`). Server only.

/** The list's section of a Casa's page: its films, the latest first. */
export type HouseholdListSection = {
  films: readonly HouseholdListFilm[]
}

const failed = (outcome: Outcome<unknown>): null => {
  if (outcome.exitCode !== 0) logEngineError(outcome)
  return null
}

/** The section of `/casas/<slug>`; null when the engine cannot run (the
 * Casa itself the page already read). */
async function householdListSection(engine: Engine, household: string, owner: Owner): Promise<HouseholdListSection | null> {
  const list = await engine.run(readHouseholdList({ household }), {
    owner: owner.person,
  })
  // A Casa she is not in is the page's 404: nothing to log.
  if (list.exitCode !== 0) return list.output.error.code === 'unknown_household' ? null : failed(list)
  return { films: list.output.films }
}

/** What the Queremos ver search says beside each film members saw
 * (#1104): "vocês viram em 8 dez 2026", "Iara viu em ...". Empty when
 * nobody saw them or the engine cannot say. */
async function householdSeenLines(engine: Engine, household: string, films: readonly string[], owner: Owner): Promise<Record<string, string>> {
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
export async function cartazWanted(engine: Engine, owner: Pick<Owner, 'person'>, household: string | null): Promise<WantedList[]> {
  const as = { owner: owner.person }
  const mine = await engine.run(listHouseholds({}), as)
  if (mine.exitCode !== 0) return failed(mine) ?? []
  const casas = mine.output.households.filter((h) => household === null || h.household === household)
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
const changeList = (engine: Engine, household: string, form: HouseholdListForm, owner: string, person?: string) => {
  const input = {
    household,
    film: form.film,
    ...(person !== undefined && { person }),
  }
  return engine.run(form.add ? addToHouseholdList(input) : removeFromHouseholdList(input), { owner })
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
  if (form === null) return destination(`${page}?lista=${noFilmPicked(posted) ? 'filme' : 'falha'}`)
  const done = await changeList(engine, household, form, poster.person)
  if (done.exitCode !== 0) {
    if (done.output.error.code === 'unknown_household') return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
    logEngineError(done)
    return destination(`${page}?lista=falha`)
  }
  return destination(form.back ?? `${page}?lista=${form.add ? 'posto' : 'tirado'}`)
}

// --- the app's ---------------------------------------------------------------

export const appHouseholdListSection = (household: string, owner: Owner) => householdListSection(appEngine(), household, owner)

export const appHouseholdSeenLines = (household: string, films: readonly string[], owner: Owner) =>
  householdSeenLines(appEngine(), household, films, owner)

export const serveHouseholdList = async (request: HouseholdListCommand, household: string) => {
  const { owner, origin } = await identity(request.http)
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
  if (!link?.selected || !link.wanted || !search.chave) return destination('/participar')
  const home = sessionLinkPath(link.session, search.chave, link.selected.person)
  const asked = parseHouseholdListForm(form)
  const back = asked?.back ?? home
  if (asked === null) return destination(`${home}&lista=falha`)
  const done = await changeList(engine, link.wanted.list.household, asked, link.wanted.signer, link.selected.person)
  if (done.exitCode === 0) return destination(back)
  logEngineError(done)
  return destination(`${home}&lista=falha`)
}

/** The route's, for the app. */
export const serveLinkList = async (request: LinkListCommand) => {
  const { owner, origin } = await identity(request.http)
  return linkListAction(request, appEngine(), serverEnv().AUTH_DATABASE_PATH, origin, owner?.person ?? null)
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
  mark(input: { household: string; show: string; upTo: string; date?: string }): Promise<Outcome<Pick<MarkHouseholdEpisodesResult, 'marked'>>>
  unmark(input: { household: string; show: string; episodes: string[] }): Promise<Outcome<unknown>>
  /** Today, for "Vimos"; null when the engine cannot say ("sem data"). */
  today(): Promise<string | null>
}

/** The Casa's shows, or null when the engine cannot say (the page does
 * without the section). */
async function householdShowsOf(household: string, shelf: HouseholdShelf): Promise<HouseholdShowsView | null> {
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
  const entry = (s: { show: string; title: string; last: EpisodeJson }) => ({
    show: s.show,
    title: s.title,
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
async function act(household: string, marking: ShowMarking, shelf: HouseholdShelf): Promise<ShowDone | null> {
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
  return done.exitCode !== 0 ? refused(done) : { kind: 'undone', show: marking.show }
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

function householdShelfFromEngine(engine: Engine, owner: string): HouseholdShelf {
  const as = { owner }
  return {
    progress: (household) => engine.run(householdProgress({ household }), as),
    episodes: (show) => engine.run(showEpisodes({ show })),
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
export const appHouseholdShows = (household: string, owner: Owner) => householdShowsOf(household, householdShelfFromEngine(appEngine(), owner.person))

/** The marking route for the app: the logged-in Dono, the process's
 * engine. */
export const serveHouseholdShows = async (request: HouseholdShowsCommand, household: string) => {
  const { owner, origin } = await identity(request.http)
  return householdShowAction(request, household, owner, householdShelfFromEngine(appEngine(), owner?.person ?? ''), origin)
}
