import type { DiaryCommand, ReactionsCommand } from '#/content/social-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
import {
  diaryAdd,
  diaryEdit,
  diaryList,
  diaryRemove,
  type DiaryEntryJson,
  type DiaryList,
  type DiaryRemoveResult,
  type Engine,
  type ErrorOutput,
  type Outcome,
  feed,
  FEED_PAGE_SIZE,
  feedWatched,
  filmCovers,
  filmTileMeta,
  socialCounts,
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
} from '@filmes/engine'
import {
  DIARY_PAGE_SIZE,
  parseDiaryForm,
  type DiaryNotice,
  type DiaryPost,
  type DiaryRefusal,
} from '#/content/diary-form'
import { DIARY_PATH } from '#/content/paths'
import { appEngine, logEngineError } from './engine'
import type { Rater } from './people'
import { cardsById } from './session-link'
import {
  parseReactionForm,
  reactionsHref,
  type ReactionAnswer,
  type ReactionPost,
} from '#/content/reaction-form'
import type { Owner } from './owners'

// The Diário page (#593): the logged-in Dono's entries, newest first, and
// the one form route (`DIARY_SEND_PATH`) that registers a film, edits an
// entry or removes one, as her own Pessoa (`diaryAdd`, `diaryEdit`,
// `diaryRemove`), signing the commit. Server only.

/** What the page and the form route need from the engine. */
interface Diaries {
  list(person: string, page: number): Promise<Outcome<DiaryList>>
  /** Acts on her Diário as the Dono `owner`, who signs the commit. */
  write(
    post: DiaryPost,
    owner: Rater,
  ): Promise<Outcome<DiaryEntryJson | DiaryRemoveResult>>
}

function diaryFromEngine(engine: Engine): Diaries {
  return {
    list: (person, page) =>
      engine.run(
        diaryList({
          handle: person,
          viewer: person,
          page,
          pageSize: DIARY_PAGE_SIZE,
        }),
        { owner: person },
      ),
    write: (post, owner) => {
      const author = { name: owner.name, email: owner.email }
      const options = { owner: owner.person }
      switch (post.kind) {
        case 'add':
          return engine.run(
            diaryAdd({ film: post.film, ...post.fields, author }),
            options,
          )
        case 'edit':
          return engine.run(
            diaryEdit({ id: post.id, ...post.fields, author }),
            options,
          )
        case 'remove':
          return engine.run(diaryRemove({ id: post.id, author }), options)
      }
    },
  }
}

/** Her entries on `page`, or null when the engine cannot run (logged). */
async function myDiaryPage(
  owner: Pick<Rater, 'person'>,
  diaries: Diaries,
  page: number,
): Promise<DiaryList | null> {
  const list = await diaries.list(owner.person, page)
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return list.output
}

function refusalOf(outcome: { output: ErrorOutput }): DiaryRefusal {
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
function back(params: Record<string, string>, page: number): Result {
  const query = new URLSearchParams(params)
  if (page > 1) query.set('pagina', String(page))
  return destination(`${DIARY_PATH}?${query.toString()}`)
}

/** Where a refused post goes back: the form with the film or the entry it
 * held, unless what it named is gone. */
function refused(post: DiaryPost, why: DiaryRefusal): Result {
  const keep: Record<string, string> = { erro: why }
  if (why !== 'alvo' && post.kind === 'add') keep.filme = post.film
  if (why !== 'alvo' && post.kind === 'edit') keep.editar = post.id
  return back(keep, post.page)
}

/** `POST /diario/enviar`: registers, edits or removes an entry of the
 * logged-in Dono's Diário, and goes back to the page saying what it did
 * (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this
 * site: the page gate does not cover this route. */
async function diaryAction(
  request: DiaryCommand,
  owner: Rater | null,
  diaries: Diaries,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const post = parseDiaryForm(request.data)
  if (post === null) return back({ erro: 'pedido' }, 1)
  const outcome = await diaries.write(post, poster)
  if (outcome.exitCode !== 0) return refused(post, refusalOf(outcome))
  return back({ feito: DONE[post.kind] }, post.page)
}

const appDiaries = () => diaryFromEngine(appEngine())

/** Her Diário's `page`, for the logged-in Dono. */
export const appMyDiary = (owner: { person: string }, page: number) =>
  myDiaryPage(owner, appDiaries(), page)

/** The form route for the app: the logged-in Dono, the process's engine. */
export const serveDiary = async (request: DiaryCommand) => {
  const { owner, origin } = await identity(request.http)
  return diaryAction(request, owner, appDiaries(), origin)
}

// The Feed page (#599, map #459): what the Pessoas she follows wrote in the
// Diário, the Listas they made or changed (`feed`, #598) and the films their
// Sessões chose (#1681, map #1676), each with the poster of its film (of a
// Lista, the first one's) and its Curtidas and comments (#1039); and under
// the timeline "Também viram" (`feedWatched`), what each of them watched
// without a day, a row of posters each. The engine already passed every
// item through the Visibilidade. Server only.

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
  item.kind === 'diary'
    ? `diary:${item.entry.id}`
    : item.kind === 'list'
      ? `list:${item.list.id}`
      : watchedTarget(item.person.handle, item.pick.film)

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
      { hearts: c.hearts, comments: c.comments },
    ]),
  )
}

const filmOf = (item: FeedItem) =>
  item.kind === 'diary'
    ? item.entry.film
    : item.kind === 'list'
      ? item.list.preview[0]?.film
      : item.pick.film

async function tileMetaById(
  engine: Engine,
  ids: readonly string[],
): Promise<ReadonlyMap<string, FilmTileMeta>> {
  if (ids.length === 0) return new Map()
  const tiles = await engine.run(filmTileMeta(ids))
  return new Map(tiles.exitCode === 0 ? tiles.output.map((t) => [t.id, t]) : [])
}

/** A page of `viewer`'s Feed after `before`; null when the engine cannot
 * run. */
async function feedPage(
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
  const films = items.flatMap((item) => filmOf(item) ?? [])
  const [cards, counts] = await Promise.all([
    tileMetaById(engine, films),
    countsOf(engine, items.map(targetOf), viewer),
  ])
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
export async function watchedCards(
  engine: Engine,
  marks: ReadonlyArray<{ handle: string; films: readonly WatchedMark[] }>,
  viewer: string | null,
): Promise<WatchedCard[][]> {
  const films = [...new Set(marks.flatMap((m) => m.films.map((f) => f.film)))]
  const targets = marks.flatMap((m) =>
    m.films.map((f) => watchedTarget(m.handle, f.film)),
  )
  const [covers, counts] = await Promise.all([
    films.length === 0
      ? null
      : engine.run(filmCovers({ films })).then((outcome) => {
          if (outcome.exitCode === 0) return outcome.output
          logEngineError(outcome)
          return null
        }),
    viewer === null
      ? new Map<string, FeedCounts>()
      : countsOf(engine, targets, viewer),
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
async function watchedRows(
  engine: Engine,
  viewer: string,
): Promise<WatchedRow[]> {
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
export const appFeedPage = (viewer: string, before?: string) =>
  feedPage(appEngine(), viewer, before)

/** "Também viram" for the app. */
export const appWatchedRows = (viewer: string) =>
  watchedRows(appEngine(), viewer)

// The Resenhas tab of Amigos (#1680, map #1676): the public entries of the
// Diário with a Resenha, from anyone whose Perfil she sees (`publicWriteups`,
// #1679), "Populares da semana" first. Each comes as a Feed card, with the
// poster of its film, the Catálogo's Portuguese title and its Curtidas and
// comments, so the tab looks like the Feed. Server only.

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
async function writeupsPage(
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
export const appWriteupsPage = (viewer: string, cursor?: string) =>
  writeupsPage(appEngine(), viewer, cursor)

// Curtidas and Comentários públicos (#602, map #459): what a page shows of
// an item (`socialCounts`, `publicComments`, whose the item is) and the one
// form route that hearts, comments, edits and removes, as the logged-in
// Pessoa (`heart`, `unheart`, `comment`, `commentEdit`, `commentRemove`).
// The engine decides who may: a public item she sees, never a heart on her
// own, an edit by the comment's author only, a removal by it or by the
// item's author. Server only.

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
async function reactionsOf(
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

const run = (engine: Engine, post: ReactionPost, owner: Owner) => {
  const author = { name: owner.name, email: owner.email }
  const options = { owner: owner.person }
  switch (post.kind) {
    case 'heart':
      return engine.run(heart({ target: post.target, author }), options)
    case 'unheart':
      return engine.run(unheart({ target: post.target, author }), options)
    case 'comment':
      return engine.run(
        comment({ target: post.target, text: post.text, author }),
        options,
      )
    case 'edit':
      return engine.run(
        commentEdit({ id: post.id, text: post.text, author }),
        options,
      )
    case 'remove':
      return engine.run(commentRemove({ id: post.id, author }), options)
  }
}

const REACTION_NOTICES: Partial<Record<ReactionPost['kind'], ReactionAnswer>> =
  {
    comment: 'comentado',
    edit: 'editado',
    remove: 'apagado',
  }

function feedRefusalOf(outcome: { output: ErrorOutput }): ReactionAnswer {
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
  const outcome = await run(engine, post, poster)
  const at = anchorOf(post)
  if (outcome.exitCode !== 0) {
    const answer = feedRefusalOf(outcome)
    const editing =
      post.kind === 'edit' && answer !== 'alvo' ? post.id : undefined
    return destination(reactionsHref(post.back, { answer, editing, at }))
  }
  return destination(
    reactionsHref(post.back, { answer: REACTION_NOTICES[post.kind], at }),
  )
}

/** The item's Curtidas and comments for the app. */
export const appReactions = (target: string, viewer: string | null) =>
  reactionsOf(appEngine(), target, viewer)

/** The form route for the app: the logged-in Pessoa, the process's engine. */
export const serveReactions = async (request: ReactionsCommand) => {
  const { owner, origin } = await identity(request.http)
  return reactionAction(request, owner, appEngine(), origin)
}
