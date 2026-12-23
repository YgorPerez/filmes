import { oneOf, within } from './form-fields'
import { KIND_PARAM, type StatsKind } from './paths'

// What a page reads from its query: what it hears back after a form (`?feito=`, `?erro=` and the like), the tab or the year
// it opens on, and the few addresses a route needs before its screen. The routes' `validateSearch` read these, so all of it
// loads on every page (AGENTS.md, "Peso do JavaScript"): what the forms ask, and how the server reads them, stays in
// `person-action.ts`. Shared by the pages and the server, so nothing here imports the engine or a server function.

/** What happened, in `?feito=`. */
const FILM_NOTICES = [
  'nota',
  'vetado',
  'veto-removido',
  'declarado',
  // The day, the text or "só eu" of her watch changed (#1742).
  'vez',
  // On her Lista do Finder, or off it (#970).
  'na-lista',
  'fora-da-lista',
  // It was there already: nothing changed.
  'igual',
  // Não vi (#2029): the film is not seen any more, with "Desfazer" for a while; and back after it.
  'nao-vi',
  'desfeito',
] as const

export type FilmNotice = (typeof FILM_NOTICES)[number]

/** Why not, in `?erro=`. */
const FILM_REFUSALS = [
  // A field is missing or holds what the page does not send.
  'pedido',
  // The Veto is not in her file any more (removed in another tab).
  'item',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
  // Não vi (#2029): a Já visto came from an import or a Sessão; "Desfazer" came after its 10 seconds.
  'visto-fora',
  'expirou',
] as const

export type FilmRefusal = (typeof FILM_REFUSALS)[number]

const isFilmNotice = within(FILM_NOTICES)

const isFilmRefusal = within(FILM_REFUSALS)

/** The film page's query: what the last form did, or why not. */
export const filmSearch = (search: Record<string, unknown>) => ({
  feito: isFilmNotice(search.feito) ? search.feito : undefined,
  erro: isFilmRefusal(search.erro) ? search.erro : undefined,
  // Não vi's due time (epoch ms): the server's hold, which "Desfazer" counts down to (#2029).
  ate:
    search.feito === 'nao-vi' &&
    Number.isSafeInteger(Number(search.ate)) &&
    Number(search.ate) > 0
      ? Number(search.ate)
      : undefined,
})

/** What the post says back, in `?feito=`. */
const CHOICE_DONE = ['salvo', 'padrao'] as const

export type ChoiceDone = (typeof CHOICE_DONE)[number]

export const isChoiceDone = within(CHOICE_DONE)

/** Why it did not save, in `?erro=`: a value the engine refused (an old
 * form, a hand-made post) or the engine's failure (`failureOf`). */
const CHOICE_REFUSALS = ['invalido', 'falha', 'indisponivel'] as const

export type ChoiceRefusal = (typeof CHOICE_REFUSALS)[number]

export const isChoiceRefusal = within(CHOICE_REFUSALS)

/** What is wrong with one field of a form, for the page to mark it before the post (#268): `required`, empty; `id`, not a
 * tt… or Q…; `film`, not a tt…; `rating`, off the scale; `target`, a Veto with neither an id nor a tag group; `both`, a Veto
 * with both; `reaction`, a reaction with no target to react to; `unpicked`, a name typed in the target's search and no
 * result picked (#447). */
export type FieldProblem = {
  field: string
  problem:
    | 'required'
    | 'id'
    | 'film'
    | 'rating'
    | 'target'
    | 'reaction'
    | 'both'
    | 'unpicked'
}

const PROBLEM_KINDS = [
  'required',
  'id',
  'film',
  'rating',
  'target',
  'reaction',
  'both',
  'unpicked',
] as const

/** `?campo=` read back; undefined when it is not one. */
export function readProblemParam(value: unknown): FieldProblem | undefined {
  if (typeof value !== 'string') return undefined
  const [name, problem] = value.split(':')
  const kind = oneOf(PROBLEM_KINDS, problem)
  return name && /^[a-z]+$/.test(name) && kind
    ? { field: name, problem: kind }
    : undefined
}

/** What happened, in `?feito=`. */
const PERSON_NOTICES = [
  // A new item went into her file.
  'gravado',
  // It was there already: nothing changed.
  'igual',
  'removido',
  // Corrected in place (#330).
  'editado',
  // An open question skipped once more, still on the list.
  'pulada',
  // Skipped twice: it left the list.
  'saiu',
  // Answered: a Declarado, and the question left the list.
  'respondida',
  // A new Pessoa, from the form of `/pessoas`.
  'criada',
  // She is a Dono now, or no longer (#166).
  'acesso-dado',
  'acesso-tirado',
  // She was taken out (#273): the answer goes to `/pessoas`.
  'removida',
  // A Conta no longer keeps her (#518).
  'cuidador-tirado',
] as const

export type PersonNotice = (typeof PERSON_NOTICES)[number]

/** Why not, in `?erro=`. */
const PERSON_REFUSALS = [
  // The id is not in the Catalog.
  'alvo',
  // A field is missing or holds what the action does not take.
  'pedido',
  // The item is not in her file any more (removed in another tab).
  'item',
  // An edit that would make it equal to another item of her file (#330).
  'repetido',
  // Access: no e-mail, or one that is not an address.
  'email',
  // Access: another Pessoa has that e-mail.
  'email-usado',
  // Access: she is a Dono already.
  'ja-dono',
  // Access: the logged-in Dono taking her own away.
  'proprio-acesso',
  // Her name (#926): another Pessoa goes by it, it is too long, or it is "dono".
  'nome-usado',
  'nome-longo',
  'nome-reservado',
  // A child's birth year (#1116) that gives no age of 0 to 17 today.
  'nascimento',
  // Taking her out (#273): she is a Dono, an import holds her history, or a Session lists her.
  'e-dono',
  'tem-import',
  'em-sessao',
  // The IMDb or Letterboxd CSV did not come (`platform/imports.ts`): the engine failed.
  'exportar',
  // "Baixar meus dados" did not come (`platform/imports.ts`): no Conta yet, or the engine failed.
  'meus-dados',
  // The engine cannot run here, or failed in a way that passes: the reason is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is in the log.
  'falha',
] as const

export type PersonRefusal = (typeof PERSON_REFUSALS)[number]

const isPersonNotice = within(PERSON_NOTICES)

export const isPersonRefusal = within(PERSON_REFUSALS)

/** A fato_id in the query (`vetos:3f2a…`), or undefined. */
const factIdParam = (value: unknown) =>
  typeof value === 'string' && /^[a-z_]+:[\w-]+$/.test(value)
    ? value
    : undefined

/** The query of a Pessoa's page and Meu gosto: what the last form did (`feito`, `erro`), where (`em`) and, refused, the
 * field it was (`campo`); after an edit, the item it saved (`item`). */
export const personSearch = (search: Record<string, unknown>) => ({
  feito: isPersonNotice(search.feito) ? search.feito : undefined,
  erro: isPersonRefusal(search.erro) ? search.erro : undefined,
  em:
    typeof search.em === 'string' && /^[a-z-]+$/.test(search.em)
      ? search.em
      : undefined,
  // Kept as the text it came as: the router writes the query back from what this gives. `readProblemParam` reads it.
  campo:
    readProblemParam(search.campo) === undefined
      ? undefined
      : (search.campo as string),
  // The item an edit just saved (#330): its fato_id, marked on the page.
  item: factIdParam(search.item),
})

/** What the Guia de início's name form did (#926), back home with `em=nome`; nothing for any other query of the home. */
export const nameSearch = (search: Record<string, unknown>) => {
  if (search.em !== 'nome') return {}
  const { feito, erro, campo } = personSearch(search)
  return { em: 'nome' as const, feito, erro, campo }
}

/** Why not, in `?erro=`. */
const PERSON_CREATE_REFUSALS = [
  // No name, or one that makes no valid slug.
  'nome',
  // "dono" is how a request finds the Dono.
  'reservado',
  // A Pessoa with that slug exists.
  'existe',
  // The name or an alias already finds another Pessoa.
  'nome-usado',
  // A Dono without an e-mail, or one that is not an address.
  'email',
  // Another Pessoa has that e-mail.
  'email-usado',
  // A birth year that is not four digits, or gives no child's age (#1222).
  'nascimento',
  // The Conta keeps as many Pessoas as `[quotas] people` allows (#527).
  'limite-pessoas',
  // The engine cannot run here, or failed in a way that passes: the reason is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is in the log.
  'falha',
] as const

export type PersonCreateRefusal = (typeof PERSON_CREATE_REFUSALS)[number]

export const isPersonCreateRefusal = within(PERSON_CREATE_REFUSALS)

/** The same, as it rides in the query: the form's field names (PT). */
export type TypedQuery = {
  nome?: string
  apelidos?: string
  dono?: 'sim'
  email?: string
  nascimento?: string
}

/** The typed values a page keeps from its query: strings only. */
export function typedQuery(search: Record<string, unknown>): TypedQuery {
  const text = (value: unknown) =>
    typeof value === 'string' && value !== '' ? value : undefined
  return {
    nome: text(search.nome),
    apelidos: text(search.apelidos),
    dono: search.dono === 'sim' ? 'sim' : undefined,
    email: text(search.email),
    nascimento: text(search.nascimento),
  }
}

/** Her Diário (#2983); `/historico` leads here. */
export const HISTORY_PATH = '/diario'

/** The public page of a watch of her Histórico (#1743), by its id or by
 * the id of the Diário entry it was (#1744), or of an import day (#1747). */
export const historyWatchPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/historico/${encodeURIComponent(id)}`

/** A comment's id: the day it was written and a number. */
export const isCommentId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}-\d+$/.test(value)

/** What `?reacao=` says: what went through, or why not. */
const REACTION_ANSWERS = [
  'comentado',
  'editado',
  'apagado',
  // The text is empty or over 2.000 letters.
  'pedido',
  // The item or the comment is gone, private now, or out of her sight.
  'alvo',
  // A Dono from before the sign-up, with no Conta of her own.
  'conta',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix.
  'falha',
] as const

export type ReactionAnswer = (typeof REACTION_ANSWERS)[number]

export const isReactionAnswer = within(REACTION_ANSWERS)

/** `?comentario=`, the comment whose edit form is open. */
export const commentParam = (value: unknown): string | undefined =>
  isCommentId(value) ? value : undefined

export const EPISODE = /^tt\d+$/

const RESULTS = ['marcado', 'desfeito', 'recusado'] as const

/** The query's part a page with the list keeps (`validateSearch`); every key optional, so a link to the page needs none. */
export type ShowSearch = {
  serie?: string
  resultado?: (typeof RESULTS)[number]
  recibo?: string
  marcados?: string
}

export const showSearch = (search: Record<string, unknown>): ShowSearch => ({
  serie:
    typeof search.serie === 'string' && EPISODE.test(search.serie)
      ? search.serie
      : undefined,
  resultado: oneOf(
    RESULTS,
    typeof search.resultado === 'string' ? search.resultado : undefined,
  ),
  recibo:
    typeof search.recibo === 'string' && /^[a-f0-9]{64}$/.test(search.recibo)
      ? search.recibo
      : undefined,
  marcados:
    typeof search.marcados === 'string' &&
    /^(?:tt\d+(?:,tt\d+)*)?$/.test(search.marcados)
      ? search.marcados
      : undefined,
})

/** What a form did. */
const MODERATION_NOTICES = [
  'denunciado',
  'bloqueado',
  'desbloqueado',
  'ocultado',
  'mantido',
  'perfil-ocultado',
  'item-ocultado',
] as const

export type ModerationNotice = (typeof MODERATION_NOTICES)[number]

const isModerationNotice = within(MODERATION_NOTICES)

/** Why a form did nothing: a request the page never sends, a reason "outro" without a text, a target gone or no longer seen,
 * and the engine's failures (`form-post.ts`). */
const MODERATION_REFUSALS = [
  'pedido',
  'texto',
  'sumiu',
  'indisponivel',
  'falha',
] as const

export type ModerationRefusal = (typeof MODERATION_REFUSALS)[number]

const isModerationRefusal = within(MODERATION_REFUSALS)

/** The page's notice or refusal, from its query. */
export const moderationSearch = (search: Record<string, unknown>) => ({
  moderacao: isModerationNotice(search.moderacao)
    ? search.moderacao
    : undefined,
  'moderacao-erro': isModerationRefusal(search['moderacao-erro'])
    ? search['moderacao-erro']
    : undefined,
})

/** Why a restore did not go through, in `?restauro-erro=`. */
const RESTORE_REFUSALS = [
  'sem-arquivo',
  'nao-e-pacote',
  'versao',
  'sem-conta',
  'expirou',
  'falha',
  'indisponivel',
] as const

export type RestoreRefusal = (typeof RESTORE_REFUSALS)[number]

/** A preview's token: what `crypto.randomUUID` gives. */
const TOKEN = /^[0-9a-f-]{36}$/u

/** Meu gosto's search params of the restore. */
export const restoreSearch = (search: Record<string, unknown>) => ({
  restaurar:
    typeof search.restaurar === 'string' && TOKEN.test(search.restaurar)
      ? search.restaurar
      : undefined,
  restauro: search.restauro === 'feito' ? ('feito' as const) : undefined,
  'restauro-erro': within(RESTORE_REFUSALS)(search['restauro-erro'])
    ? search['restauro-erro']
    : undefined,
})

/** The slugs of `?p=a,b`, each once, in order; none for anything else. */
export function groupSlugs(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return [
    ...new Set(
      value
        .split(',')
        .map((slug) => slug.trim())
        .filter(Boolean),
    ),
  ]
}

/** The year tab in the address (`?ano=2025`, #621): four digits, or all
 * time. */
export function searchYear(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^\d{4}$/.test(text) ? Number(text) : null
}

/** The kind in the address (`?tipo=series`, #629): the films unless it
 * names another. */
export function searchKind(value: unknown): StatsKind {
  return value === KIND_PARAM.shows
    ? 'shows'
    : value === KIND_PARAM.all
      ? 'all'
      : 'films'
}

/** The search of a page with the switch: the kind's word, left out for
 * the films. */
export const kindSearch = (value: unknown) => {
  const word = KIND_PARAM[searchKind(value)]
  return word === null ? undefined : word
}
