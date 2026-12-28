// Você, Amigos and Listas of the phone (#2155, map #2146, ADR 0017): what `/api/pessoal/<read>` answers and what
// `POST /api/pessoal/<action>` does. Each read is the site's own builder (`lists.ts`), returned as it built it; each
// action is the engine operation the site's form runs, as her Conta. Who may see and do what stays the engine's
// (`canSee`, the Bloqueio, the Oculto): what she may not see is the same 404 as what does not exist. Server only.

import {
  episodeCommentsPage,
  feedPage,
  feedRun,
  followListPage,
  followState,
  historyPage,
  listsView,
  moderationFromEngine,
  ownProfilePage,
  profilePage,
  profileSearch,
  publicList,
  reactionsOf,
  runFollow,
  runListCreate,
  runListSave,
  titleWriteupsAfter,
  writeDiary,
  watchesPage,
  writeupsPage,
  type FeedCard,
} from './lists'
import {
  BLOCK_ID,
  favoritesSet,
  listClone,
  searchTitles,
  listDelete,
  type Engine,
  type ErrorOutput,
  type Outcome,
} from '@filmes/engine'
import { kindSides } from '@filmes/finder/kind-choices'
import {
  FLAG_REASON_LABELS,
  type BlockView,
  type FeedView,
  type FollowListView,
  type HistoryView,
  type ListView,
  type ListsView,
  type ProfileView,
  type ReactionsView,
  type SocialAction,
  type SocialActions,
  type WriteupsView,
} from '@filmes/finder/social-views'
import {
  cancelInvite,
  inviteSite,
  inviteView,
  makeInvite,
} from './friend-invite'
import { ownerAuthor } from './people'
import type { TitleWriteupsPage } from '@filmes/finder/title-page'
import type { Owner } from './owners'
import { favoriteAsk, favoriteTitles } from './favorites'
import type { DiaryDone, DiaryPost } from '@filmes/finder/diary'
import { isEpisodeTarget, isCommentId } from '#/content/reaction-search'
import { WATCH_TEXT_MAX } from '#/content/person-action'
import {
  LIST_ID,
  invalid,
  missing,
  reply,
  unavailable,
  viewRefusal,
} from './app-reply'

/** Who asks: her Conta and Pessoa, and the sealing of the Amigos cursors (`finder-personal.ts`). */
export type SocialCaller = {
  account: string
  owner: Owner
  /** The engine's key inside a sealed `antes` of `read`: undefined for none, null when it is not one she got. */
  openCursor: (read: string, sealed: string | null) => string | null | undefined
  sealCursor: (read: string, next: string | null) => string | null
}

/** What a builder gave: the view, the 404 of what she may not see, or the 503 of an engine that could not run. */
const answer = <T>(view: T | 'unknown' | null) =>
  viewRefusal(view) ?? reply(view)

const HANDLE = /^[\w.-]{1,64}$/
const TARGET = /^[a-z]+:[\w.:-]{1,200}$/
/** The `next` of a history page (the day, the day it entered and the Fato's id), only compared by the engine. */
const CURSOR_MAX = 300
const QUERY_MAX = 64

/** A query value of `shape`: undefined without one, null when it cannot be one. */
const queryOf = (url: URL, name: string, shape: RegExp) => {
  const value = url.searchParams.get(name)
  if (value === null) return undefined
  return shape.test(value) ? value : null
}

/** The Perfil a read is about: `de`, or hers. */
const handleOf = (url: URL, caller: SocialCaller) => {
  const of = queryOf(url, 'de', HANDLE)
  return of === undefined ? caller.owner.person : of
}

async function readProfile(url: URL, engine: Engine, caller: SocialCaller) {
  const handle = handleOf(url, caller)
  if (handle === null) return invalid()
  const me = caller.owner.person
  // Only her own Perfil reads as a follower ("Como os outros me veem").
  const as =
    url.searchParams.get('como') === 'seguidor' && handle === me
      ? ('follower' as const)
      : ('self' as const)
  const [page, follow] = await Promise.all([
    caller.owner.borrowed && handle === me && as === 'self'
      ? ownProfilePage(engine, me)
      : profilePage(engine, handle, me, as),
    followState(engine, handle, caller.owner),
  ])
  if (page === 'unknown' || page === null) return answer(page)
  const view: ProfileView = { ...page, follow }
  return reply(view)
}

async function readHistory(url: URL, engine: Engine, caller: SocialCaller) {
  const handle = handleOf(url, caller)
  const before = url.searchParams.get('antes') ?? undefined
  if (handle === null || !isDiaryCursor(before)) return invalid()
  const page = await historyPage(
    engine,
    handle,
    caller.owner.person,
    before,
    handle === caller.owner.person &&
      url.searchParams.get('como') === 'seguidor'
      ? 'follower'
      : 'self',
    !url.searchParams.has('de'),
    kindSides(Object.fromEntries(url.searchParams)),
  )
  return answer<HistoryView>(page)
}

/** What goes in a Lista, a Coleção or Queremos ver: films, séries and anime (#3189). An app from before them leaves
 * the séries out by their `kind`. */
async function readTitles(url: URL, engine: Engine) {
  const query = url.searchParams.get('q')?.trim()
  if (!query || query.length > QUERY_MAX) return invalid()
  const results = await engine.run(searchTitles({ query, limit: 10 }))
  if (results.exitCode !== 0) return refused(results)
  return reply({
    films: results.output.titles.map(({ id, title, year, kind, anime }) => ({
      id,
      title,
      year,
      kind,
      anime,
    })),
  })
}

async function readLists(url: URL, engine: Engine, caller: SocialCaller) {
  const handle = handleOf(url, caller)
  if (handle === null) return invalid()
  return answer<ListsView>(await listsView(engine, handle, caller.owner.person))
}

async function readList(url: URL, engine: Engine, caller: SocialCaller) {
  const id = queryOf(url, 'id', LIST_ID)
  const handle = handleOf(url, caller)
  if (!id || handle === null) return invalid()
  return answer<ListView>(
    await publicList(engine, handle, id, caller.owner.person),
  )
}

async function readFeed(url: URL, engine: Engine, caller: SocialCaller) {
  const before = caller.openCursor('feed', url.searchParams.get('antes'))
  if (before === null) return invalid()
  const page = await feedPage(engine, caller.owner.person, before)
  if (page === null) return unavailable()
  const next = caller.sealCursor('feed', page.next)
  if (url.searchParams.get('blocos') !== '1')
    return reply({
      items: await itemsWithoutBlocks(engine, caller.owner.person, page.items),
      next,
    })
  const view: FeedView = { ...page, next }
  return reply(view)
}

/** The most films a Finder from before the blocks gets of one. */
const OLDER_FILMS = 100

/** The items as a Finder from before the blocks (#2960) draws them: it fails on a kind it does not know. The films of an
 * import are its import day, any other block its films one by one. */
async function itemsWithoutBlocks(
  engine: Engine,
  viewer: string,
  items: readonly FeedCard[],
) {
  const older = await Promise.all(
    items.map(async (item) => {
      if (item.kind !== 'block') return [item]
      const { at, person, target, source, counts } = item
      const page = await watchesPage(
        engine,
        person.handle,
        item.id,
        viewer,
        undefined,
        OLDER_FILMS,
      )
      const watches =
        page === null || page === 'unknown' ? item.watches : page.block.watches
      if (source !== null)
        return [
          {
            kind: 'imports',
            at,
            person,
            target,
            source: { kind: source },
            day: item.to,
            watches,
            poster: item.poster,
            counts,
          },
        ]
      return watches.map(({ with: company, poster, ...watch }) => ({
        kind: company === null ? 'watch' : 'session',
        at,
        person,
        watch,
        poster,
        ...(company !== null && { with: company }),
      }))
    }),
  )
  return older.flat()
}

/** A page of one block of the Feed (`de`, `id`). */
async function readBlock(url: URL, engine: Engine, caller: SocialCaller) {
  const handle = handleOf(url, caller)
  const id = url.searchParams.get('id') ?? ''
  const before = url.searchParams.get('antes')
  if (
    handle === null ||
    !BLOCK_ID.test(id) ||
    (before !== null && (before === '' || before.length > CURSOR_MAX))
  )
    return invalid()
  return answer<BlockView>(
    await watchesPage(
      engine,
      handle,
      id,
      caller.owner.person,
      before ?? undefined,
    ),
  )
}

const TITLE = /^tt\d{1,12}$/

/** The Resenhas of one title (`id`, #3832), on its page. */
async function readTitleWriteups(
  id: string,
  url: URL,
  engine: Engine,
  caller: SocialCaller,
) {
  const read = `resenhas:${id}`
  const cursor = caller.openCursor(read, url.searchParams.get('antes'))
  if (cursor === null) return invalid()
  const page = await titleWriteupsAfter(engine, id, caller.owner.person, cursor)
  if (page === null) return unavailable()
  const view: TitleWriteupsPage = {
    ...page,
    next: caller.sealCursor(read, page.next),
  }
  return reply(view)
}

async function readWriteups(url: URL, engine: Engine, caller: SocialCaller) {
  const id = queryOf(url, 'id', TITLE)
  if (id === null) return invalid()
  if (id !== undefined) return readTitleWriteups(id, url, engine, caller)
  const cursor = caller.openCursor('resenhas', url.searchParams.get('antes'))
  if (cursor === null) return invalid()
  const page = await writeupsPage(engine, caller.owner.person, cursor)
  if (page === null) return unavailable()
  const view: WriteupsView = {
    ...page,
    next: caller.sealCursor('resenhas', page.next),
  }
  return reply(view)
}

const followReader =
  (side: 'followers' | 'following') =>
  async (url: URL, engine: Engine, caller: SocialCaller) => {
    const handle = handleOf(url, caller)
    const page = Number(url.searchParams.get('pag') ?? '1')
    if (handle === null || !Number.isInteger(page) || page < 1 || page > 1000)
      return invalid()
    const read = await followListPage(
      engine,
      handle,
      caller.owner.person,
      side,
      page,
    )
    if (read === 'unknown' || read === null) return answer(read)
    const view: FollowListView = {
      profile: { handle: read.profile.handle, name: read.profile.name },
      list: read.list,
    }
    return reply(view)
  }

async function readPeople(url: URL, engine: Engine, caller: SocialCaller) {
  const query = (url.searchParams.get('q') ?? '').trim()
  if (query.length > QUERY_MAX) return invalid()
  return reply(await profileSearch(engine, caller.owner.person, query))
}

async function readReactions(url: URL, engine: Engine, caller: SocialCaller) {
  const target = queryOf(url, 'alvo', TARGET)
  if (!target) return invalid()
  const view: ReactionsView | null = await reactionsOf(
    engine,
    target,
    caller.owner.person,
  )
  return view === null ? missing() : reply(view)
}

/** Each read of Você, Amigos and Listas. */
export const SOCIAL_READERS = {
  perfil: readProfile,
  historico: readHistory,
  listas: readLists,
  lista: readList,
  'lista-filmes': readTitles,
  /** What she may pick as a Favorito (#3197). */
  'favoritos-titulos': async (url, engine, caller) => {
    const ask = favoriteAsk({
      query: url.searchParams.get('q') ?? undefined,
      after: url.searchParams.get('antes') ?? undefined,
    })
    if (!ask) return invalid()
    const page = await favoriteTitles(engine, caller.owner.person, ask)
    return page.exitCode === 0 ? reply(page.output) : refused(page)
  },
  feed: readFeed,
  bloco: readBlock,
  resenhas: readWriteups,
  seguidores: followReader('followers'),
  seguindo: followReader('following'),
  pessoas: readPeople,
  convite: async (_url, engine, caller) => {
    const view = await inviteView(engine, caller.owner, inviteSite())
    return view === null ? unavailable() : reply(view)
  },
  conversa: async ({ searchParams }, engine, { owner }) => {
    const target = searchParams.get('alvo')
    const page = Number(searchParams.get('pag') ?? 1)
    if (!isEpisodeTarget(target) || !Number.isSafeInteger(page) || page < 1)
      return invalid()
    return answer(
      await episodeCommentsPage(engine, owner, {
        target,
        page,
        reveal: searchParams.get('mostrar') === 'sim',
      }),
    )
  },
  reacoes: readReactions,
} satisfies Record<
  string,
  (url: URL, engine: Engine, caller: SocialCaller) => Promise<Response>
>

// --- the actions -------------------------------------------------------------------------------------------------

/** What the engine's refusal says to the phone: the code, with the status it means. */
function refused({ output }: { output: ErrorOutput }) {
  const { code, reason } = output.error
  const status =
    code === 'not_found'
      ? 404
      : code === 'invalid_usage' || code.startsWith('unknown_')
        ? 400
        : code === 'rate_limited' || code === 'quota_exceeded'
          ? 429
          : 503
  return reply({ error: reason ?? code }, status)
}

/** An action's answer: done, with the id of the Lista it made, or the refusal. */
const done = (outcome: Outcome<unknown>, id?: string) =>
  outcome.exitCode === 0
    ? reply({ ok: true, ...(id !== undefined && { id }) })
    : refused(outcome)

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

const isFlag = (value: unknown): value is keyof typeof FLAG_REASON_LABELS =>
  typeof value === 'string' && Object.hasOwn(FLAG_REASON_LABELS, value)

/** Each action's body, as the phone sends it, or null when it cannot be one. */
const BODIES: {
  [A in SocialAction]: (
    body: Record<string, unknown>,
  ) => SocialActions[A] | null
} = {
  seguir: ({ handle, on }) =>
    isText(handle, 64) && HANDLE.test(handle) && typeof on === 'boolean'
      ? { handle, on }
      : null,
  'convite-criar': ({ open }) => (typeof open === 'boolean' ? { open } : null),
  'convite-cancelar': () => ({}),
  curtir: ({ target, on }) =>
    isText(target, 220) && TARGET.test(target) && typeof on === 'boolean'
      ? { target, on }
      : null,
  comentar: ({ target, text, spoiler }) =>
    isText(target, 220) && TARGET.test(target) && isText(text, 4000)
      ? { target, text, spoiler: spoiler === true }
      : null,
  'comentario-editar': ({ id, text, spoiler }) =>
    isCommentId(id) && isText(text, 4000) && typeof spoiler === 'boolean'
      ? { id, text, spoiler }
      : null,
  'comentario-ocultar': ({ id, reason }) =>
    isCommentId(id) && isFlag(reason) ? { id, reason } : null,
  'comentario-apagar': ({ id }) => (isText(id, 200) && id ? { id } : null),
  'lista-criar': ({ title, film }) =>
    isText(title, 400) && (film === undefined || isText(film, 32))
      ? { title, ...(film && { film }) }
      : null,
  'lista-salvar': listBody,
  'lista-excluir': ({ id }) =>
    isText(id, 10) && LIST_ID.test(id) ? { id } : null,
  'lista-copiar': ({ id }) =>
    isText(id, 10) && LIST_ID.test(id) ? { id } : null,
  denunciar: ({ target, reason, text }) =>
    isText(target, 220) &&
    TARGET.test(target) &&
    isFlag(reason) &&
    (text === undefined || isText(text, 2000))
      ? { target, reason, ...(text && { text }) }
      : null,
  bloquear: ({ handle }) =>
    isText(handle, 64) && HANDLE.test(handle) ? { handle } : null,
  favoritos: ({ films }) =>
    Array.isArray(films) && films.every((film) => isText(film, 32))
      ? { films }
      : null,
  diario: diaryBody,
}

const DIARY_FIELDS = [
  'action',
  'origin',
  'id',
  'day',
  'unknownDay',
  'rating',
  'thought',
  'rewatch',
  'spoiler',
  'onlyMe',
] as const

/** An edit or a removal of an entry of the Diário, as the site's form sends it; `parseHistoryForm` says what it means. */
function diaryBody(body: Record<string, unknown>): DiaryPost | null {
  const fields: Partial<Record<(typeof DIARY_FIELDS)[number], string>> = {}
  for (const name of DIARY_FIELDS) {
    const value = body[name]
    if (value === undefined) continue
    if (!isText(value, WATCH_TEXT_MAX)) return null
    fields[name] = value
  }
  return fields as DiaryPost
}

const DIARY_STATUS = {
  pedido: 400,
  alvo: 404,
  indisponivel: 503,
  falha: 503,
} as const

async function editDiary(engine: Engine, poster: Owner, post: DiaryPost) {
  const answer = await writeDiary(engine, post, poster)
  if ('erro' in answer)
    return reply({ error: answer.erro }, DIARY_STATUS[answer.erro])
  const done: DiaryDone = {
    ok: true,
    ...(answer.aviso && { warning: answer.aviso }),
  }
  return reply(done)
}

/** The `antes` of a page of the Diário: none, or the last page's `next`. */
export const isDiaryCursor = (before: unknown): before is string | undefined =>
  before === undefined || (isText(before, CURSOR_MAX) && before !== '')

type ListBody = SocialActions['lista-salvar']

/** The whole Lista she saves; the engine says what a title, a film or a size it refuses is. */
function listBody(body: Record<string, unknown>): ListBody | null {
  const head = listHead(body)
  const items = head && listItems(body.items)
  return head && items ? { ...head, items } : null
}

/** The Lista's own fields: its id, title, description, numbering and who sees it. */
function listHead(
  body: Record<string, unknown>,
): Omit<ListBody, 'items'> | null {
  const { id, title, description, ranked, visibility } = body
  const named = isText(id, 10) && LIST_ID.test(id) && isText(title, 400)
  const described = description === null || isText(description, 4000)
  const seen = visibility === 'public' || visibility === 'private'
  return named && described && seen && typeof ranked === 'boolean'
    ? { id, title, description, ranked, visibility }
    : null
}

/** Each film with her note, or null when one of them cannot be. */
function listItems(items: unknown): ListBody['items'] | null {
  if (!Array.isArray(items) || items.length > 1000) return null
  const films: ListBody['items'] = []
  for (const item of items) {
    const { film, note } = (item ?? {}) as Record<string, unknown>
    if (!isText(film, 20) || !(note === null || isText(note, 2000))) return null
    films.push({ film, note })
  }
  return films
}

type Run<A extends SocialAction> = (
  engine: Engine,
  poster: Owner,
  body: SocialActions[A],
) => Promise<Response>

const back = '/'

/** Each action: the engine operation the site's form runs. */
const RUNS: { [A in SocialAction]: Run<A> } = {
  seguir: async (engine, poster, { handle, on }) =>
    done(await runFollow(engine, poster, handle, on)),
  'convite-criar': async (engine, poster, { open }) => {
    const invite = await makeInvite(engine, poster, inviteSite(), open)
    return invite === null ? unavailable() : reply({ ok: true, invite })
  },
  'convite-cancelar': async (engine, poster) =>
    (await cancelInvite(engine, poster)) ? reply({ ok: true }) : unavailable(),
  curtir: async (engine, poster, { target, on }) =>
    done(
      await feedRun(
        engine,
        { kind: on ? 'heart' : 'unheart', target, back },
        poster,
      ),
    ),
  comentar: async (engine, poster, body) =>
    done(await feedRun(engine, { kind: 'comment', ...body, back }, poster)),
  'comentario-editar': async (engine, poster, body) =>
    done(await feedRun(engine, { kind: 'edit', ...body, back }, poster)),
  'comentario-ocultar': async (engine, poster, { id, reason }) =>
    poster.admin
      ? done(
          await moderationFromEngine(engine).hide(
            'comment:' + id,
            FLAG_REASON_LABELS[reason],
          ),
        )
      : invalid(),
  'comentario-apagar': async (engine, poster, { id }) =>
    done(await feedRun(engine, { kind: 'remove', id, back }, poster)),
  'lista-criar': async (engine, poster, { title, film }) => {
    const made = await runListCreate(engine, poster, title, filmsOf(film))
    return done(made, made.exitCode === 0 ? made.output.id : undefined)
  },
  'lista-salvar': async (engine, poster, list) =>
    done(await runListSave(engine, poster, list)),
  'lista-excluir': async (engine, poster, { id }) =>
    done(await engine.run(listDelete({ id }), { owner: poster.person })),
  'lista-copiar': async (engine, poster, { id }) => {
    const copy = await engine.run(listClone({ id }), { owner: poster.person })
    return done(copy, copy.exitCode === 0 ? copy.output.id : undefined)
  },
  denunciar: async (engine, _poster, { target, reason, text }) =>
    done(await moderationFromEngine(engine).flag(target, reason, text)),
  bloquear: async (engine, _poster, { handle }) =>
    done(await moderationFromEngine(engine).block(handle)),
  favoritos: async (engine, poster, { films }) =>
    done(
      await engine.run(
        favoritesSet({
          person: poster.person,
          author: ownerAuthor(poster),
          films,
        }),
        { owner: poster.person },
      ),
    ),
  diario: editDiary,
}

export const isSocialAction = (action: string): action is SocialAction =>
  Object.hasOwn(RUNS, action)

/** One action of the phone, with its JSON body. */
export async function socialAction(
  action: SocialAction,
  request: Request,
  engine: Engine,
  poster: Owner,
) {
  const raw: unknown = await request.json().catch(() => null)
  return runSocialAction(action, raw, engine, poster)
}

export async function runSocialAction(
  action: SocialAction,
  raw: unknown,
  engine: Engine,
  poster: Owner,
) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
    return invalid()
  const body = BODIES[action](raw as Record<string, unknown>)
  if (body === null) return invalid()
  return (RUNS[action] as Run<typeof action>)(engine, poster, body as never)
}

const filmsOf = (film?: string) => ({ films: film ? [film] : [] })
