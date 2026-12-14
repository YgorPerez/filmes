import type { ChoiceSettingsInput } from '#/content/taste-inputs'
import type { Bonus, ChoiceSettings, ChoiceValues } from '@filmes/engine'
import { within, oneOf } from './form-fields'
import { MY_TASTE } from './paths'
import type { PersonActionInput, PersonCreateInput } from './people-mutations'
import { NEVER_AGAIN } from './film-action'
import { isStremioAnswer } from './stremio'

// Como o app escolhe (#1000, map #985): a screen of Meu gosto where the
// logged-in Pessoa sets, for herself, the Candidate minimums (films and
// series), the weight of each elo and the bonuses. The elo weights took
// the place of the Ajuste (#1300): they weigh only her own Evidências, and
// a Dono sets them for a Pessoa she keeps too (`?pessoa=`). It posts to
// `POST /meu-gosto/como-escolhe/enviar` (the whole form, or `acao=padrao`
// for "Voltar ao padrão") and hears back in `?feito=` or `?erro=`. Shared by
// the page and the server, so nothing here imports the engine.

export const CHOICE_PATH = `${MY_TASTE}/como-escolhe`
export const CHOICE_ACTION = `${CHOICE_PATH}/enviar`

/** What the post says back, in `?feito=`. */
const CHOICE_DONE = ['salvo', 'padrao'] as const
export type ChoiceDone = (typeof CHOICE_DONE)[number]
export const isChoiceDone = within(CHOICE_DONE)

/** Why it did not save, in `?erro=`: a value the engine refused (an old
 * form, a hand-made post) or the engine's failure (`failureOf`). */
const CHOICE_REFUSALS = ['invalido', 'falha', 'indisponivel'] as const
export type ChoiceRefusal = (typeof CHOICE_REFUSALS)[number]
export const isChoiceRefusal = within(CHOICE_REFUSALS)

/** The screen of another Pessoa (#1300); her own without one. */
export const choicePathOf = (person?: string) =>
  person === undefined
    ? CHOICE_PATH
    : `${CHOICE_PATH}?pessoa=${encodeURIComponent(person)}`

export const choiceBack = (
  answer: { done: ChoiceDone } | { refusal: ChoiceRefusal },
  person?: string,
) => {
  const path = choicePathOf(person)
  const joint = path.includes('?') ? '&' : '?'
  return 'done' in answer
    ? `${path}${joint}feito=${answer.done}`
    : `${path}${joint}erro=${answer.refusal}`
}

/** The elos the screen weighs, the engine's `[path.weight]` keys. */
export const CHOICE_LINKS = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
  'series',
  'creator',
  'genre',
] as const
export type ChoiceLink = (typeof CHOICE_LINKS)[number]

/** The Pessoa the post is for, when not the poster herself. */
export const choicePersonOf = (form: ChoiceSettingsInput) =>
  form.person?.trim() || undefined

/** The minimum IMDb ratings the screen offers, from 5 to 9. */
export const RATING_STEPS = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9] as const

/** The minimum votes it offers. The Catálogo has the titles with 100 or
 * more. */
export const VOTE_STEPS = [
  100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000,
] as const

/** The multiples of the default an elo or a bonus takes. */
export const WEIGHT_STEPS = [0, 0.5, 1, 1.5, 2] as const

/** A field's name: `film-min_rating`, `link-director`, `bonus-era`. */
export const minimumField = (
  kind: 'film' | 'show',
  key: 'min_rating' | 'min_votes',
) => `${kind}-${key}`
export const linkField = (link: string) => `link-${link}`
export const bonusField = (bonus: Bonus) => `bonus-${bonus}`

/** A step's value as the form sends it: four places at most. */
export const stepValue = (value: number) =>
  String(Math.round(value * 10_000) / 10_000)

/** The form's numbers, as the engine takes them: every field the form
 * has, by part; `defaults` gives the elos and bonuses to read. A field that
 * is not a number is left out (the default). */
export const parseChoiceForm = (
  form: ChoiceSettingsInput,
  defaults: ChoiceValues,
): ChoiceSettings => {
  const number = (name: string) => {
    const value = form.settings[name]?.[0]?.trim() || undefined
    if (value === undefined) return undefined
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  const part = (
    entries: ReadonlyArray<readonly [string, number | undefined]>,
  ) =>
    Object.fromEntries(
      entries.filter(
        (entry): entry is [string, number] => entry[1] !== undefined,
      ),
    )
  const minimums = (kind: 'film' | 'show') =>
    part([
      ['min_rating', number(minimumField(kind, 'min_rating'))],
      ['min_votes', number(minimumField(kind, 'min_votes'))],
    ])
  return {
    film: minimums('film'),
    show: minimums('show'),
    links: part(
      Object.keys(defaults.links).map((link) => [
        link,
        number(linkField(link)),
      ]),
    ),
    bonuses: part(
      (Object.keys(defaults.bonuses) as Bonus[]).map((bonus) => [
        bonus,
        number(bonusField(bonus)),
      ]),
    ),
  }
}

/** Whether the post is "Voltar ao padrão". */
export const isReset = (form: ChoiceSettingsInput) =>
  form.action?.trim() === 'padrao'

// What a Pessoa's page can ask (`POST /pessoas/<slug>/acao`) and what it
// hears back in its query: `?feito=<notice>` or `?erro=<refusal>`. Shared by
// the page and the server (`platform/people.ts`), so nothing here imports
// the engine.

/** The form's `acao`, one per `pessoa` action the page offers. */
const PERSON_ACTIONS = [
  'declarar',
  'relatar',
  'visto',
  'vetar',
  'pular',
  'responder',
  'remover',
  // Corrects an item in place (#330).
  'editar',
  // Access (#166): only an admin, checked by the server.
  'dar-acesso',
  'tirar-acesso',
  // Takes out a Pessoa made by mistake (#273).
  'remover-pessoa',
  // Her own page: a Conta that keeps her loses it (#518).
  'tirar-cuidador',
  // Her Favoritos, the whole list in its new order (#660).
  'favoritos',
  // Her own name (#926): Meu gosto's Conta and the Guia de início.
  'renomear',
  // A child's birth year (#1116), or `tirar` to take it out.
  'nascimento',
] as const

type Reaction = 'love' | 'like' | 'dislike' | 'hate'

/** A Declarado or a Relato as the form says it. */
type Statement = {
  text: string
  target?: string
  reaction?: Reaction
  source?: string
}

export type PersonAction =
  | ({ kind: 'state' } & Statement)
  | ({ kind: 'report' } & Statement)
  | { kind: 'seen'; film: string; rating?: string; source?: string }
  | { kind: 'veto'; text: string; target: string; group: boolean }
  | { kind: 'skip'; text: string; subject?: string }
  | { kind: 'answer'; question: string; text: string; reaction?: Reaction }
  | {
      kind: 'remove'
      what: 'stated' | 'report' | 'veto' | 'seen'
      id: string
    }
  | Edit
  | { kind: 'grant'; email: string }
  | { kind: 'revoke' }
  | { kind: 'delete' }
  | { kind: 'dropKeeper'; keeper: string }
  | { kind: 'favorites'; films: string[] }
  | { kind: 'rename'; name: string }
  | { kind: 'birthYear'; birthYear: number | null }
  // Her Lista do filmes (#564), from the film page (#970): no form of the
  // Pessoa's page sends these.
  | { kind: 'want'; film: string }
  | { kind: 'unwant'; film: string }

const REACTIONS = ['love', 'like', 'dislike', 'hate'] as const
const REMOVABLE = ['stated', 'report', 'veto', 'seen'] as const
// A Nota as the forms give it: 1 to 10 with "/10" (#268), or the engine's
// own 0,5 to 5.
const RATING = /^(?:(?:[1-9]|10)\/10|[1-4](?:,5)?|0,5|5)$/
const ID = /^(?:tt|Q)\d+$/

/** An item corrected in place (#330): the form comes prefilled and sends
 * every field, so an empty target, reaction or Nota clears it. */
export type Edit =
  | {
      kind: 'edit'
      what: 'stated' | 'report'
      id: string
      text: string
      target: string | null
      reaction: Reaction | null
      source?: string
    }
  | {
      kind: 'edit'
      what: 'veto'
      id: string
      text: string
      target: string
    }
  | {
      kind: 'edit'
      what: 'seen'
      id: string
      rating: string | null
      source?: string
    }

type Reader = (form: PersonActionInput) => PersonAction | null

/** A Declarado or a Relato: a target must be an id, and a reaction needs
 * one. */
const statement =
  (kind: 'state' | 'report'): Reader =>
  (form) => {
    const text = form.text?.trim() || undefined
    const target = form.target?.trim() || undefined
    const reaction = oneOf(REACTIONS, form.reaction?.trim() || undefined)
    if (!text) return null
    if (target !== undefined && !ID.test(target)) return null
    if (reaction !== undefined && target === undefined) return null
    return {
      kind,
      text,
      target,
      reaction,
      source: form.source?.trim() || undefined,
    }
  }

const seen: Reader = (form) => {
  const film = form.film?.trim() || undefined
  const rating = form.rating?.trim() || undefined
  if (!film || !/^tt\d+$/.test(film)) return null
  if (rating !== undefined && !RATING.test(rating)) return null
  return {
    kind: 'seen',
    film,
    rating,
    source: form.source?.trim() || undefined,
  }
}

/** A Veto to a tag group (`grupo`) or to an id (`alvo`), never both: the
 * form would not say which one it means (#330). The phrase is optional once
 * the target is there (#1275): without it, the Veto says "nunca mais", as
 * on the film's page. */
const veto: Reader = (form) => {
  const text = form.text?.trim() || NEVER_AGAIN
  const group = form.group?.trim() || undefined
  const target = form.target?.trim() || undefined
  if (group !== undefined && target !== undefined) return null
  if (group !== undefined)
    return { kind: 'veto', text, target: group, group: true }
  if (!target || !ID.test(target)) return null
  return { kind: 'veto', text, target, group: false }
}

const skip: Reader = (form) => {
  const text = form.text?.trim() || undefined
  return text
    ? { kind: 'skip', text, subject: form.subject?.trim() || undefined }
    : null
}

const answer: Reader = (form) => {
  const text = form.text?.trim() || undefined
  const question = form.question?.trim() || undefined
  const reaction = oneOf(REACTIONS, form.reaction?.trim() || undefined)
  return text && question ? { kind: 'answer', question, text, reaction } : null
}

const remove: Reader = (form) => {
  const what = oneOf(REMOVABLE, form.what?.trim() || undefined)
  const id = form.id?.trim() || undefined
  return what && id ? { kind: 'remove', what, id } : null
}

const edit: Reader = (form) => {
  const what = oneOf(REMOVABLE, form.what?.trim() || undefined)
  const id = form.id?.trim() || undefined
  if (!what || !id) return null
  if (what === 'seen') {
    const rating = form.rating?.trim() || undefined
    if (rating !== undefined && !RATING.test(rating)) return null
    return {
      kind: 'edit',
      what,
      id,
      rating: rating ?? null,
      source: form.source?.trim() || undefined,
    }
  }
  if (what === 'veto') {
    const read = veto(form)
    return read?.kind === 'veto'
      ? { kind: 'edit', what, id, text: read.text, target: read.target }
      : null
  }
  const read = statement(what === 'stated' ? 'state' : 'report')(form)
  if (read?.kind !== 'state' && read?.kind !== 'report') return null
  return {
    kind: 'edit',
    what,
    id,
    text: read.text,
    target: read.target ?? null,
    reaction: read.reaction ?? null,
    source: read.source,
  }
}

const grant: Reader = (form) => {
  const email = form.email?.trim() || undefined
  return email ? { kind: 'grant', email } : null
}

/** The keeper by her own Pessoa's slug (#518). */
const dropKeeper: Reader = (form) => {
  const keeper = form.keeper?.trim() || undefined
  return keeper && /^[\w-]+$/.test(keeper)
    ? { kind: 'dropKeeper', keeper }
    : null
}

/** The most Favoritos a Pessoa has, as the engine's `FAVORITES_MAX`. */
export const FAVORITES_MAX = 4

/** Her Favoritos (#660): `filmes`, the list in its new order, and with
 * `adicionar` the film of the add form (`filme`) at the end. */
const favorites: Reader = (form) => {
  const films = (form.films?.trim() || '').split(',').filter(Boolean)
  if (form.add?.trim()) {
    const film = form.film?.trim() || undefined
    if (film === undefined) return null
    films.push(film)
  }
  if (films.length > FAVORITES_MAX) return null
  return films.every((film) => /^tt\d+$/.test(film))
    ? { kind: 'favorites', films }
    : null
}

/** The name she goes by (#926): the engine checks what else a name must
 * be. */
const rename: Reader = (form) => {
  const name = form.name?.trim() || undefined
  return name ? { kind: 'rename', name } : null
}

/** A child's birth year (#1116): four digits, or `tirar` to take it
 * out; the engine checks it is a child's age. */
const birthYear: Reader = (form) => {
  if (form.remove?.trim()) return { kind: 'birthYear', birthYear: null }
  const year = form.year?.trim() || undefined
  return year && /^\d{4}$/.test(year)
    ? { kind: 'birthYear', birthYear: Number(year) }
    : null
}

const READERS: Record<(typeof PERSON_ACTIONS)[number], Reader> = {
  declarar: statement('state'),
  relatar: statement('report'),
  visto: seen,
  vetar: veto,
  pular: skip,
  responder: answer,
  remover: remove,
  editar: edit,
  'dar-acesso': grant,
  'tirar-acesso': () => ({ kind: 'revoke' }),
  'remover-pessoa': () => ({ kind: 'delete' }),
  'tirar-cuidador': dropKeeper,
  favoritos: favorites,
  renomear: rename,
  nascimento: birthYear,
}

/** An action only an admin may take: giving or taking a Pessoa's access. */
export const isAccessAction = (action: PersonAction) =>
  action.kind === 'grant' || action.kind === 'revoke'

/** What is wrong with one field of a form, for the page to mark it before
 * the post (#268): `required`, empty; `id`, not a tt… or Q…; `film`, not a
 * tt…; `rating`, off the scale; `target`, a Veto with neither an id nor a
 * tag group; `both`, a Veto with both; `reaction`, a reaction with no
 * target to react to; `unpicked`, a name typed in the target's search and
 * no result picked (#447). */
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

const statementProblem = (form: PersonActionInput): FieldProblem | null => {
  const target = form.target?.trim() || undefined
  if (!form.text?.trim()) return { field: 'texto', problem: 'required' }
  if (target !== undefined && !ID.test(target))
    return { field: 'alvo', problem: 'id' }
  if (form.reaction?.trim() && target === undefined)
    return { field: 'alvo', problem: 'reaction' }
  return null
}

const PROBLEMS: Partial<
  Record<
    (typeof PERSON_ACTIONS)[number],
    (form: PersonActionInput) => FieldProblem | null
  >
> = {
  declarar: statementProblem,
  relatar: statementProblem,
  visto: (form) => {
    const film = form.film?.trim() || undefined
    const rating = form.rating?.trim() || undefined
    if (!film) return { field: 'filme', problem: 'required' }
    if (!/^tt\d+$/.test(film)) return { field: 'filme', problem: 'film' }
    if (rating !== undefined && !RATING.test(rating))
      return { field: 'nota', problem: 'rating' }
    return null
  },
  vetar: (form) => {
    const target = form.target?.trim() || undefined
    if (form.group?.trim())
      return target === undefined ? null : { field: 'alvo', problem: 'both' }
    if (target === undefined) return { field: 'alvo', problem: 'target' }
    return ID.test(target) ? null : { field: 'alvo', problem: 'id' }
  },
  editar: (form) => {
    const what = oneOf(REMOVABLE, form.what?.trim() || undefined)
    if (what === 'seen') {
      const rating = form.rating?.trim() || undefined
      return rating !== undefined && !RATING.test(rating)
        ? { field: 'nota', problem: 'rating' }
        : null
    }
    if (what === 'veto') return PROBLEMS.vetar?.(form) ?? null
    return statementProblem(form)
  },
  responder: (form) =>
    form.text?.trim() ? null : { field: 'texto', problem: 'required' },
  'dar-acesso': (form) =>
    form.email?.trim() ? null : { field: 'email', problem: 'required' },
  renomear: (form) =>
    form.name?.trim() ? null : { field: 'nome', problem: 'required' },
  nascimento: (form) =>
    form.remove?.trim() || form.year?.trim()
      ? null
      : { field: 'ano', problem: 'required' },
  favoritos: (form) => {
    if (!form.add?.trim()) return null
    const film = form.film?.trim() || undefined
    if (!film) return { field: 'filme', problem: 'required' }
    return /^tt\d+$/.test(film) ? null : { field: 'filme', problem: 'film' }
  },
}

/** The first field of the form that its action would refuse, or null: the
 * page marks it and keeps the post (`ActionForm`); the server refuses the
 * same form as `pedido`. */
export function formProblem(form: PersonActionInput): FieldProblem | null {
  const kind = oneOf(PERSON_ACTIONS, form.action?.trim() || undefined)
  if (!kind) return null
  return unpicked(form) ?? PROBLEMS[kind]?.(form) ?? null
}

/** The name of the target's search field (`TargetField`), which the form
 * posts only with the JavaScript: what was typed, not a target. */
export const searchFieldOf = (name: string) => `${name}_busca`

/** A name typed in a target's search with no result picked (#447): it is
 * not a target, and a Veto or a Declarado without one would go wrong. A
 * Veto's tag group takes the target's place. */
const unpicked = (form: PersonActionInput): FieldProblem | null => {
  if (form.filmSearch?.trim() && !form.film?.trim())
    return { field: 'filme', problem: 'unpicked' }
  if (form.targetSearch?.trim() && !form.target?.trim() && !form.group?.trim())
    return { field: 'alvo', problem: 'unpicked' }
  return null
}

/** The form's action, or null when a field is missing or not one the page
 * offers. Whatever the engine itself checks (the target in the Catalog,
 * the text's words) it checks again. */
export function parseAction(form: PersonActionInput): PersonAction | null {
  const kind = oneOf(PERSON_ACTIONS, form.action?.trim() || undefined)
  return kind ? READERS[kind](form) : null
}

/** The ficha a removal comes back to, by what it removes. */
const REMOVED_IN: Record<(typeof REMOVABLE)[number], string> = {
  stated: 'declarados',
  report: 'relatos',
  veto: 'vetos',
  seen: 'vistos',
}

/** The ficha each action comes back to. */
const SPOTS: Record<(typeof PERSON_ACTIONS)[number], string> = {
  declarar: 'declarados',
  relatar: 'relatos',
  visto: 'vistos',
  vetar: 'vetos',
  pular: 'perguntas',
  responder: 'perguntas',
  remover: 'vetos',
  editar: 'vetos',
  'dar-acesso': 'acesso',
  'tirar-acesso': 'acesso',
  'remover-pessoa': 'remover-pessoa',
  'tirar-cuidador': 'cuidam',
  favoritos: 'favoritos',
  renomear: 'nome',
  nascimento: 'idade',
}

/** Where on her page the form's answer goes (#273): the id of the ficha
 * that posted, so the page comes back there (`#<spot>`) and says what
 * happened inside it. Undefined for a form that is not one of the
 * page's. */
export function spotOf(form: PersonActionInput): string | undefined {
  const kind = oneOf(PERSON_ACTIONS, form.action?.trim() || undefined)
  if (!kind) return undefined
  if (kind === 'remover' || kind === 'editar') {
    const what = oneOf(REMOVABLE, form.what?.trim() || undefined)
    return what ? REMOVED_IN[what] : SPOTS[kind]
  }
  return SPOTS[kind]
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

/** A field problem as `?campo=` carries it: `alvo:target`. */
export const problemParam = ({ field: name, problem }: FieldProblem) =>
  `${name}:${problem}`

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

/** What an action did: its notice, and for an edit the item as it is now
 * (its fato_id), which the page marks (#330). */
export type PersonDone = PersonNotice | { notice: 'editado'; item: string }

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
  // Her name (#926): another Pessoa goes by it, it is too long, or it is
  // "dono".
  'nome-usado',
  'nome-longo',
  'nome-reservado',
  // A child's birth year (#1116) that gives no age of 0 to 17 today.
  'nascimento',
  // Taking her out (#273): she is a Dono, an import holds her history, or
  // a Session lists her.
  'e-dono',
  'tem-import',
  'em-sessao',
  // The IMDb or Letterboxd CSV did not come (`platform/imports.ts`): the
  // engine failed.
  'exportar',
  // "Baixar meus dados" did not come (`platform/imports.ts`): no Conta yet,
  // or the engine failed.
  'meus-dados',
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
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

/** The query of a Pessoa's page and Meu gosto: what the last form did
 * (`feito`, `erro`), where (`em`) and, refused, the field it was
 * (`campo`); before the JavaScript, the item open for editing
 * (`editar`); after an edit, the item it saved (`item`). */
export const personSearch = (search: Record<string, unknown>) => ({
  feito: isPersonNotice(search.feito) ? search.feito : undefined,
  erro: isPersonRefusal(search.erro) ? search.erro : undefined,
  em:
    typeof search.em === 'string' && /^[a-z-]+$/.test(search.em)
      ? search.em
      : undefined,
  // Kept as the text it came as: the router writes the query back from
  // what this gives. `readProblemParam` reads it.
  campo:
    readProblemParam(search.campo) === undefined
      ? undefined
      : (search.campo as string),
  // The item open for editing before the JavaScript (#330): its fato_id.
  editar: factIdParam(search.editar),
  // The item an edit just saved (#330): its fato_id, marked on the page.
  item: factIdParam(search.item),
  // What her Stremio ficha did (#698).
  stremio: isStremioAnswer(search.stremio) ? search.stremio : undefined,
})

/** A Relato's source when the form gives none: who told it, since several
 * Donos may tell (and be told about). */
export const reportSource = (teller: string) => `descrição de ${teller}`

/** What the Guia de início's name form did (#926), back home with
 * `em=nome`; nothing for any other query of the home. */
export const nameSearch = (search: Record<string, unknown>) => {
  if (search.em !== 'nome') return {}
  const { feito, erro, campo } = personSearch(search)
  return { em: 'nome' as const, feito, erro, campo }
}

// What the "Acrescentar Pessoa" form of `/pessoas` posts
// (`POST /pessoas/nova/enviar`) and what the list hears back when it is
// refused: `/pessoas?erro=<refusal>` with what the Dono typed, so one typo
// does not make her start over. On success the new Pessoa's page opens with
// `?feito=criada`. Shared by the page and the server
// (`platform/people.ts`), so nothing here imports the engine.
//
// Fields (PT, as the other forms): `nome`, `apelidos` (separated by
// commas), `dono` (checkbox, `sim`), `email` and, for who is no Dono,
// `nascimento`, a child's birth year (#1222).

/** The new Pessoa as the form says it, with the engine's names
 * (`personCreate`). */
export type NewPersonForm = {
  name: string
  aliases: string[]
  owner: boolean
  email?: string
  /** A child's birth year (#1222); never a Dono's. */
  birthYear?: number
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
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type PersonCreateRefusal = (typeof PERSON_CREATE_REFUSALS)[number]

export const isPersonCreateRefusal = within(PERSON_CREATE_REFUSALS)

/** What the Dono typed, to fill the form again after a refusal. */
export type TypedPerson = {
  name?: string
  aliases?: string
  owner?: boolean
  email?: string
  birthYear?: string
}

/** The same, as it rides in the query: the form's field names (PT). */
type TypedQuery = {
  nome?: string
  apelidos?: string
  dono?: 'sim'
  email?: string
  nascimento?: string
}

/** What the form held. */
export const typedPerson = (form: PersonCreateInput): TypedPerson => ({
  name: form.name?.trim() || undefined,
  aliases: form.aliases?.trim() || undefined,
  owner: form.owner?.trim() === 'sim' || undefined,
  email: form.email?.trim() || undefined,
  birthYear: form.birthYear?.trim() || undefined,
})

/** The query that brings it back. */
export const queryOfTyped = (typed: TypedPerson): TypedQuery => ({
  nome: typed.name,
  apelidos: typed.aliases,
  dono: typed.owner ? 'sim' : undefined,
  email: typed.email,
  nascimento: typed.birthYear,
})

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

/** The query's values back in the form's terms. */
export const typedOfQuery = (query: TypedQuery): TypedPerson => ({
  name: query.nome,
  aliases: query.apelidos,
  owner: query.dono === 'sim' || undefined,
  email: query.email,
  birthYear: query.nascimento,
})

/** The new Pessoa, or why the form cannot make one. The engine checks the
 * rest (the slug, the address, who has it). An e-mail typed for someone
 * who is not a Dono is left out: only a Dono has one, to log in; so is a
 * birth year typed for a Dono, who is no child. */
export function parseNewPerson(
  form: PersonCreateInput,
): NewPersonForm | 'nome' | 'email' | 'nascimento' {
  const typed = typedPerson(form)
  if (!typed.name) return 'nome'
  const aliases = (typed.aliases ?? '')
    .split(',')
    .map((alias) => alias.trim())
    .filter((alias) => alias !== '')
  if (!typed.owner) {
    const year = typed.birthYear?.trim()
    if (!year) return { name: typed.name, aliases, owner: false }
    if (!/^\d{4}$/.test(year)) return 'nascimento'
    return { name: typed.name, aliases, owner: false, birthYear: Number(year) }
  }
  if (!typed.email) return 'email'
  return { name: typed.name, aliases, owner: true, email: typed.email }
}
