import type { ShowState } from '@filmes/engine'
import {
  isShowStateAction,
  SHOW_STATE_ACTIONS,
} from '@filmes/finder/show-state'
import { within, oneOf, dayOf } from './form-fields'
import { historyWatchPath } from './history-paths'
import {
  isCommentId,
  isEpisodeTarget,
  type ReactionAnswer,
} from './reaction-search'
import { EPISODE } from './show-search'
import { personPath, titlePath } from './paths'
import type { FilmActionInput } from '#/content/gallery'
import type { ShowActionInput } from '#/content/show-action'
import type { HistoryInput } from './lists'
import type { ReactionsInput } from '#/content/reactions'

// What the film page's forms ask (`POST /filme/<id>/acao`, #473) and what the page hears back in its query:
// `?feito=<notice>` or `?erro=<refusal>`. Shared by the page and the server (`platform/film-actions.ts`), so nothing here
// imports the engine.

const FILM_ACTIONS = [
  'nota',
  'vetar',
  'remover-veto',
  'declarar',
  'quero-ver',
  'tirar-da-lista',
  'registrar',
  'vez',
  'nao-vi',
  'desfazer-nao-vi',
  'pular-fillers',
  'incluir-fillers',
  'pausar',
  'largar',
  'retomar',
] as const

/** A Nota, a Veto on the film or one taken out, a Declarado about the film, or the film put on her Lista do Finder or taken
 * off it (#970). A Nota that `replaces` her current one edits it in place, when it is in her file; a Declarado that
 * `replaces` one of hers edits it (#1542). A watch with no id records a new Já visto. A
 * Declarado with no `reaction` is the misto: it weighs neither way, and only the Nota counts. */
export type FilmAction =
  | { kind: 'rate'; rating: number; replaces?: string }
  | { kind: 'veto'; text: string }
  | { kind: 'unveto'; id: string }
  | {
      kind: 'state'
      text: string
      reaction: 'like' | 'dislike' | null
      replaces?: string
    }
  | { kind: 'want' }
  | { kind: 'unwant' }
  | ({ kind: 'watch'; id?: string } & FilmWatch)
  // Não vi (#2029): her app Já visto, Nota and logged watch of the film deleted; and "Desfazer", which brings them back.
  | { kind: 'unsee' }
  | { kind: 'restore' }
  | { kind: 'skipFiller' }
  | { kind: 'includeFiller' }
  // Pausado or Larguei of a série (#4190), or neither.
  | { kind: 'showState'; state: ShowState | null }

/** What she says of the watch of her Nota (#1742): the day (`today`, a date, or null for "não lembro"), "já tinha visto", "o
 * que achou" with its spoiler, and "só eu". */
export type FilmWatch = {
  readonly watched: string | null
  readonly rewatch: boolean
  readonly text: string | null
  readonly spoiler: boolean
  readonly private: boolean
}

/** The day of a watch when the form leaves it blank. */
export const TODAY = 'today'

/** The longest "o que achou", in letters, as the Diário's Resenha. */
export const WATCH_TEXT_MAX = 20_000

/** The Veto's text when the form leaves it empty, as the Cartaz's Nunca mais (#400); the Pessoa's Veto too (#1275). */
export const NEVER_AGAIN_TEXT = 'nunca mais'

/** The sides of "Isso conta" (#1542): misto weighs neither way. */
export const STATEMENT_SIDES = ['a-favor', 'misto', 'contra'] as const
export type StatementSide = (typeof STATEMENT_SIDES)[number]

const SIDE_REACTIONS: Record<StatementSide, 'like' | 'dislike' | null> = {
  'a-favor': 'like',
  misto: null,
  contra: 'dislike',
}

/** Where "Isso conta" starts after a Nota (#1542): 6 or more is for the film, 5 or less against it. */
export const sideOfRating = (rating: number): StatementSide =>
  rating >= 6 ? 'a-favor' : 'contra'

/** The side of a Declarado she already wrote. */
export const sideOfReaction = (
  reaction: 'love' | 'like' | 'dislike' | 'hate' | null,
): StatementSide =>
  reaction === null
    ? 'misto'
    : reaction === 'love' || reaction === 'like'
      ? 'a-favor'
      : 'contra'

/** A Nota this low offers the Veto of the film beside the Declarado (#1542). */
export const VETO_OFFER_MAX = 3

const FILM_ACTION_RATING = /^(?:[1-9]|10)$/
const FACT_ID = /^[a-z_]+:[\w-]+$/

type FilmActionReader = (form: FilmActionInput) => FilmAction | null

const FILM_ACTION_READERS: Record<
  (typeof FILM_ACTIONS)[number],
  FilmActionReader
> = {
  nota: (form) => {
    const rating = form.rating?.trim() || undefined
    const replaces = form.replaces?.trim() || undefined
    if (!rating || !FILM_ACTION_RATING.test(rating)) return null
    if (replaces !== undefined && !FACT_ID.test(replaces)) return null
    return { kind: 'rate', rating: Number(rating), replaces }
  },
  vetar: (form) => ({
    kind: 'veto',
    text: form.text?.trim() || NEVER_AGAIN_TEXT,
  }),
  'remover-veto': (form) => {
    const id = form.id?.trim() || undefined
    return id && FACT_ID.test(id) ? { kind: 'unveto', id } : null
  },
  declarar: (form) => {
    const text = form.text?.trim() || undefined
    const side = oneOf(STATEMENT_SIDES, form.side?.trim() || undefined)
    const replaces = form.replaces?.trim() || undefined
    if (!text || !side) return null
    if (replaces !== undefined && !FACT_ID.test(replaces)) return null
    return {
      kind: 'state',
      text,
      reaction: SIDE_REACTIONS[side],
      replaces,
    }
  },
  'quero-ver': () => ({ kind: 'want' }),
  'tirar-da-lista': () => ({ kind: 'unwant' }),
  vez: readWatch,
  registrar: readWatch,
  'nao-vi': () => ({ kind: 'unsee' }),
  'desfazer-nao-vi': () => ({ kind: 'restore' }),
  'pular-fillers': () => ({ kind: 'skipFiller' }),
  'incluir-fillers': () => ({ kind: 'includeFiller' }),
  pausar: readShowState,
  largar: readShowState,
  retomar: readShowState,
}

function readShowState({ action }: FilmActionInput): FilmAction | null {
  const key = action?.trim()
  if (!key || !isShowStateAction(key)) return null
  return { kind: 'showState', state: SHOW_STATE_ACTIONS[key] }
}

function readWatch(form: FilmActionInput): FilmAction | null {
  const edit = form.action === 'vez'
  const id = watchIdOf(form.id)
  if (edit && id === undefined) return null
  const day = watchDayOf(form.day)
  const text = watchTextOf(form.thought)
  if (day === undefined || text === undefined) return null
  return {
    kind: 'watch',
    id: edit ? id : undefined,
    watched: form.unknownDay === undefined ? day : null,
    ...watchFlagsOf(form, text),
  }
}

/** Her Nota's fato_id, or undefined when absent or not one. */
function watchIdOf(raw: string | undefined) {
  const id = raw?.trim()
  return id && FACT_ID.test(id) ? id : undefined
}

/** The day typed (today when left empty), or undefined when it is no date. */
function watchDayOf(raw: string | undefined) {
  const typed = raw?.trim()
  return typed ? dayOf(typed) : TODAY
}

/** What she thought (null when empty), or undefined when it runs past the limit. */
function watchTextOf(raw: string | undefined) {
  const text = raw?.trim() || null
  return text !== null && text.length > WATCH_TEXT_MAX ? undefined : text
}

function watchFlagsOf(form: FilmActionInput, text: string | null) {
  return {
    rewatch: form.rewatch !== undefined,
    text,
    spoiler: text !== null && form.spoiler !== undefined,
    private: form.onlyMe !== undefined,
  }
}

/** The form's action, or null when a field is missing or holds what the page never sends. */
export function parseFilmAction(form: FilmActionInput): FilmAction | null {
  const kind = oneOf(FILM_ACTIONS, form.action?.trim() || undefined)
  return kind ? FILM_ACTION_READERS[kind](form) : null
}

/** How long "Desfazer" holds after a Não vi (#2029), before the removal goes to Trakt. */
export const UNSEE_UNDO_MS = 10_000

/** What a card's sheet asks on `/perfis` beside the title's own actions
 * (#2968). */
export const CASA_MARKS = {
  seen: 'ja-vi',
  unsee: 'nao-vi',
  restore: 'desfazer-nao-vi',
} as const

/** Where the film page's forms post. */
export const filmActionPath = (film: string) =>
  `/filme/${encodeURIComponent(film)}/acao`

/** The Declarado a Já vi, mas reveria writes (the engine's `REWATCH_TEXT`,
 * #401): the page reads it to know the film is marked. */
export const REWATCH_STATEMENT = 'já vi, mas reveria'

// What the Diário's forms post (`POST /historico/enviar`, #1743, map #1740) and what the page hears back in its query:
// `?feito=` what was done, or `?erro=` why not, and `?aviso=` when a change kept here did not reach Trakt. An app watch
// (`origem=app`) is edited or removed by its fato_id, and so is a watch her connected Trakt gave (`origem=trakt`, #1745:
// only its day and Nota); a Diário entry became an app watch (#1744). A Sessão's watch (`origem=sessao`, map #1740) only
// takes "só eu", and is never removed here. Shared by the page and the server (`platform/history.ts`), so nothing here
// imports the engine.

export const HISTORY_SEND_PATH = '/historico/enviar'

/** Where an editable watch lives: her file's `## Já vistos` (a Diário entry too, #1744), her connected Trakt (#1745), or a
 * Sessão she was in (only its "só eu"). */
const HISTORY_ORIGINS = ['app', 'trakt', 'sessao'] as const
export type HistoryOrigin = (typeof HISTORY_ORIGINS)[number]

/** What the edit says of the watch; every field is sent, the form coming prefilled. */
export type HistoryFields = {
  /** `YYYY-MM-DD`; `null` for "não lembro"; absent when the day field came blank, which keeps the day. */
  readonly watched?: string | null
  /** From 1 to 10; `null` takes the Nota out. */
  readonly rating: number | null
  readonly rewatch: boolean
  readonly text: string | null
  readonly spoiler: boolean
  readonly private: boolean
}

export type HistoryPost =
  | {
      kind: 'edit'
      origin: HistoryOrigin
      id: string
      fields: HistoryFields
    }
  | { kind: 'remove'; origin: HistoryOrigin; id: string }

const HISTORY_FORM_FACT_ID = /^[a-z_]+:[\w-]+$/
const HISTORY_FORM_RATING = /^(?:[1-9]|10)$/

const idOf = (id: string | undefined) =>
  id !== undefined && HISTORY_FORM_FACT_ID.test(id) ? id : undefined

function fieldsOf(form: HistoryInput): HistoryFields | null {
  const typed = form.day?.trim() || undefined
  const day = typed === undefined ? undefined : dayOf(typed)
  if (typed !== undefined && day === undefined) return null
  const rating = form.rating?.trim() || undefined
  if (rating !== undefined && !HISTORY_FORM_RATING.test(rating)) return null
  const text = form.thought?.trim() || null
  if (text !== null && text.length > WATCH_TEXT_MAX) return null
  return {
    ...(form.unknownDay !== undefined
      ? { watched: null }
      : day !== undefined && { watched: day }),
    rating: rating === undefined ? null : Number(rating),
    rewatch: form.rewatch !== undefined,
    text,
    spoiler: text !== null && form.spoiler !== undefined,
    private: form.onlyMe !== undefined,
  }
}

/** The post, or null when a field holds what the page never sends. */
export function parseHistoryForm(form: HistoryInput): HistoryPost | null {
  const origin = oneOf(HISTORY_ORIGINS, form.origin?.trim() || undefined)
  if (!origin) return null
  const id = idOf(form.id?.trim() || undefined)
  if (id === undefined) return null
  switch (form.action) {
    case 'editar': {
      const fields = fieldsOf(form)
      return fields === null ? null : { kind: 'edit', origin, id, fields }
    }
    case 'apagar':
      return origin === 'sessao' ? null : { kind: 'remove', origin, id }
    default:
      return null
  }
}

/** What went through, in `?feito=`. */
const HISTORY_NOTICES = ['editado', 'apagado'] as const
export type HistoryNotice = (typeof HISTORY_NOTICES)[number]
export const isHistoryNotice = within(HISTORY_NOTICES)

/** Why not, in `?erro=`. */
const HISTORY_REFUSALS = [
  // A field holds what the engine refuses: a day still to come, say.
  'pedido',
  // The watch is gone, or not hers to change.
  'alvo',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type HistoryRefusal = (typeof HISTORY_REFUSALS)[number]
export const isHistoryRefusal = within(HISTORY_REFUSALS)

/** Why a change kept here did not reach Trakt, in `?aviso=` (#1745): Trakt refused her grant (`reconectar`), or failed, did
 * not take it or did not know the film (`trakt`). */
const HISTORY_WARNINGS = ['trakt', 'reconectar'] as const
export type HistoryWarning = (typeof HISTORY_WARNINGS)[number]
export const isHistoryWarning = within(HISTORY_WARNINGS)

// Curtidas and Comentários públicos on a page (#602, map #459): what their forms post (`REACTIONS_SEND_PATH`) and what the
// page hears back in `?reacao=`. The read a page's loader makes is in `reactions.ts`. A watch that was an entry of the
// Diário has them on `/u/<handle>/historico/<id>` (#1743, #1744; `/u/<handle>/diario/<id>` comes there); a Lista (#596)
// takes them with `readReactions` in its loader and `<Reactions>` on its page. Shared by the pages and the server
// (`platform/reactions.ts`), so nothing here imports the engine outside a handler.

/** Where the forms of Curtidas and comments post. */
export const REACTIONS_SEND_PATH = '/reacoes/enviar'

/** The public page of a film she watched, from her Perfil's "Já viu" (#1682, map #1676). */
export const watchedPath = (handle: string, film: string) =>
  `/u/${encodeURIComponent(handle)}/viu/${encodeURIComponent(film)}`

/** A watch's own page, where its Curtidas and comments are (#1747): by the
 * id of the Diário entry it was (#1744), else by its own. */
export const watchPagePath = (
  handle: string,
  watch: { readonly target: string; readonly id: string },
) =>
  historyWatchPath(
    handle,
    watch.target.startsWith('diary:')
      ? watch.target.slice('diary:'.length)
      : watch.id,
  )

/** An item a Curtida or a comment is about: `diary:<id>`, `list:<id>`, `seen:<slug>.<tconst>`, a film she watched (#1678),
 * `imports:<slug>.<kind>.<day>`, an import day (#1747), or `watches:<slug>.<block>`, a Feed block (#2960). */
const TARGET =
  /^(?:(?:diary|list):[0-9a-z-]+|seen:[0-9a-z-]+\.[0-9a-z]+|imports:[0-9a-z-]+\.[a-z]+\.r?\d{4}-\d{2}-\d{2}|watches:[0-9a-z-]+\.(?:semana|import-[a-z]+)-\d{4}-\d{2}-\d{2})$/

const isReactionTarget = (value: unknown): value is string =>
  typeof value === 'string' && TARGET.test(value)

/** A path of this site to go back to, with no query: never another site's (`//host`). The only escape is the `:` of a
 * watch's id (`%3A`, #1747). */
const BACK = /^\/(?!\/)(?:[\w.~/-]|%3A)*$/

/** One post: a Curtida, its undoing, a comment, its edit, its removal. The
 * page it came from (`back`) is where the answer goes. */
export type ReactionPost =
  | { kind: 'heart' | 'unheart'; target: string; back: string }
  | {
      kind: 'comment'
      target: string
      text: string
      spoiler?: boolean
      back: string
    }
  | { kind: 'edit'; id: string; text: string; spoiler?: boolean; back: string }
  | { kind: 'remove'; id: string; back: string }

/** The post, or null when a field holds what the page never sends. */
export function parseReactionForm(form: ReactionsInput): ReactionPost | null {
  const back = form.back?.trim() || undefined
  if (back === undefined || !BACK.test(back)) return null
  const target = form.target?.trim() || undefined
  const id = form.id?.trim() || undefined
  // The engine says what an empty or too long text is.
  const text = form.text ?? ''
  const episode = isEpisodeTarget(target)
  const spoiler = episode ? { spoiler: form.spoiler === 'sim' } : {}
  switch (form.action) {
    case 'curtir':
    case 'descurtir':
      return target &&
        ((target.startsWith('comment:') &&
          isCommentId(target.slice('comment:'.length))) ||
          isReactionTarget(target))
        ? {
            kind: form.action === 'curtir' ? 'heart' : 'unheart',
            target,
            back,
          }
        : null
    case 'comentar':
      return target && (episode || isReactionTarget(target))
        ? { kind: 'comment', target, text, back, ...spoiler }
        : null
    case 'editar-comentario':
      return isCommentId(id)
        ? { kind: 'edit', id, text, back, ...spoiler }
        : null
    case 'apagar-comentario':
      return isCommentId(id) ? { kind: 'remove', id, back } : null
    default:
      return null
  }
}

/** Where a post goes back: the page, with the answer and the comment
 * whose form stays open, at the hearts or the comments. */
export function reactionsHref(
  back: string,
  {
    answer,
    editing,
    at,
  }: { answer?: ReactionAnswer; editing?: string; at?: string } = {},
): string {
  const query = new URLSearchParams()
  if (answer) query.set('reacao', answer)
  if (editing) query.set('comentario', editing)
  const text = query.toString()
  return `${back}${text ? `?${text}` : ''}${at ? `#${at}` : ''}`
}

/** `<kind>:<id>` when it is an item Curtidas and comments are about, else null. */
export const reactionTarget = (value: unknown): string | null =>
  isReactionTarget(value) ? value : null

// Continuar assistindo (#520): the forms that mark a Pessoa's episodes (`POST /series/marcar`) and what the page hears back
// in its query. Shared by the pages and the server (`platform/show-progress.ts`), so nothing here imports the engine.

/** Where the title page (#529) lists a show's seasons: a marking made there comes back to it. */
export const SEASONS_ANCHOR = 'temporadas'

/** Where every marking form posts. */
export const SHOW_MARK_PATH = '/series/marcar'

const WHERE = ['inicio', 'pessoa', 'titulo'] as const

/** The page a form comes back to: the home, her page, or the show's title page (#529). */
export type ShowFormWhere = (typeof WHERE)[number]

/** What a marking form asks: every episode of the show up to `upTo` (with `now`, "Vi": the one she just watched, dated
 * today), or taking out the ones a marking just marked (the undo). Whose list it is the form says apart: a Pessoa's
 * (`ShowAction`) or a Casa's (#526, its address). */
export type ShowMarking =
  | { kind: 'mark'; show: string; upTo: string; now: boolean }
  | { kind: 'undo'; show: string; episodes: string[] }

/** What the title page asks of a Parte (#4189), by its Episódios: to mark them all, or to give it a Nota (null takes it
 * out). */
type PartAction =
  | { kind: 'markPart'; show: string; episodes: string[] }
  | {
      kind: 'ratePart'
      show: string
      episodes: string[]
      rating: number | null
    }

/** A marking of a Pessoa's list, or of a part of a show. */
export type ShowAction = (ShowMarking | PartAction) & { person: string }

/** What `acao` says of a Parte. */
export const PART_ACTIONS = { mark: 'parte', rate: 'nota-da-parte' } as const

/** The episodes the form names, or null with none or one it cannot name. */
function episodesOf(form: ShowActionInput) {
  const episodes = [
    ...new Set(form.episodes.map((value) => value.trim()).filter(Boolean)),
  ]
  return episodes.length > 0 && episodes.every((e) => EPISODE.test(e))
    ? episodes
    : null
}

/** What the form asks of a part, or null when it is of none. */
function parsePartAction(form: ShowActionInput): PartAction | null {
  const show = form.show?.trim()
  const episodes = episodesOf(form)
  if (!show || !EPISODE.test(show) || !episodes) return null
  const action = form.action?.trim()
  if (action === PART_ACTIONS.mark) return { kind: 'markPart', show, episodes }
  if (action !== PART_ACTIONS.rate) return null
  const rating = form.rating?.trim()
  if (!rating) return { kind: 'ratePart', show, episodes, rating: null }
  if (!FILM_ACTION_RATING.test(rating)) return null
  return { kind: 'ratePart', show, episodes, rating: Number(rating) }
}

/** The form's marking, or null when a field is missing or wrong. */
export function parseShowMarking(form: ShowActionInput): ShowMarking | null {
  const show = form.show?.trim() || undefined
  if (!show || !EPISODE.test(show)) return null
  if (form.action?.trim() === 'desfazer') {
    const episodes = episodesOf(form)
    return episodes && { kind: 'undo', show, episodes }
  }
  const upTo = form.upTo?.trim() || undefined
  return upTo && EPISODE.test(upTo)
    ? {
        kind: 'mark',
        show,
        upTo,
        now: form.now?.trim() === 'sim',
      }
    : null
}

/** The form's action on her list, or null when a field is missing or wrong. */
export function parseShowAction(form: ShowActionInput): ShowAction | null {
  const person = form.person?.trim() || undefined
  const marking = parsePartAction(form) ?? parseShowMarking(form)
  return person && marking ? { ...marking, person } : null
}

/** The page the form names (`voltar`); her page by default. */
export const whereOf = (form: ShowActionInput): ShowFormWhere =>
  oneOf(WHERE, form.back?.trim() || undefined) ?? 'pessoa'

/** The address of the page a form comes back to. */
export const showPagePath = (
  where: ShowFormWhere,
  person: string,
  self: boolean,
  show: string,
) => {
  if (where === 'inicio') return '/'
  return where === 'titulo' ? titlePath(show, 'show') : personPath(person, self)
}

/** What the last marking did, as the query says it. */
export type ShowDone =
  | { kind: 'marked'; show: string; episodes: string[]; receipt?: string }
  | { kind: 'undone'; show: string }
  | { kind: 'refused'; show: string }
  /** Her Nota of a part was given or taken out. */
  | { kind: 'rated'; show: string }

/** The query a marking comes back with: `serie`, `resultado` and, for a
 * marking, the episodes it marked (`marcados`), which its undo takes out. */
export function showDoneQuery(done: ShowDone): Record<string, string> {
  const result = {
    marked: 'marcado',
    undone: 'desfeito',
    refused: 'recusado',
    rated: 'avaliado',
  } as const
  return {
    serie: done.show,
    resultado: result[done.kind],
    ...(done.kind === 'marked' && done.receipt && { recibo: done.receipt }),
    ...(done.kind === 'marked' && { marcados: done.episodes.join(',') }),
  }
}

// "Restaurar de um pacote" (#642), beside "Baixar meus dados" on Meu gosto: the upload posts to `RESTORE_PATH`, which comes
// back with the preview's token (`?restaurar=`), then with what the confirm did (`?restauro=`, `?restauro-erro=`). Shared by
// the page and the server.

export const RESTORE_PATH = '/meus-dados/restaurar'
