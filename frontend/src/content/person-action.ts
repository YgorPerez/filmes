import type { ChoiceSettingsInput } from '#/content/form-fields'
import type { Bonus, ChoiceSettings, ChoiceValues, FlagReason } from '@filmes/engine'
import { within, oneOf } from './form-fields'
import { MY_TASTE, personPath, titlePath } from './paths'
import type { PersonActionInput, PersonCreateInput } from './people-mutations'
import type { FilmActionInput, ShowActionInput } from '#/content/gallery'
import type { DiaryInput, ReactionsInput, ModerationActionInput } from '#/content/lists'
import type { StremioFormInput } from '#/content/people-mutations'

// What the film page's forms ask (`POST /filme/<id>/acao`, #473) and what the page hears back in its query:
// `?feito=<notice>` or `?erro=<refusal>`. Shared by the page and the server (`platform/film-page.ts`), so nothing
// here imports the engine.

const FILM_ACTIONS = ['nota', 'vetar', 'remover-veto', 'declarar', 'quero-ver', 'tirar-da-lista'] as const

/** A Nota, a Veto on the film or one taken out, a Declarado about the
 * film, or the film put on her Lista do filmes or taken off it (#970). A
 * Nota that `replaces` her current one edits it in place, when it is in
 * her file; a Declarado that `replaces` one of hers edits it (#1542).
 * Já vi with no Nota and Já vi, mas reveria are only the swipe's (#1542).
 * A Declarado with no `reaction` is the misto: it weighs neither way, and
 * only the Nota counts. */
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

/** The Veto's text when the form leaves it empty, as the Cartaz's Nunca
 * mais (#400); the Pessoa's Veto too (#1275). */
const NEVER_AGAIN = 'nunca mais'

/** The sides of "Isso conta" (#1542): misto weighs neither way. */
export const STATEMENT_SIDES = ['a-favor', 'misto', 'contra'] as const
export type StatementSide = (typeof STATEMENT_SIDES)[number]

const SIDE_REACTIONS: Record<StatementSide, 'like' | 'dislike' | null> = {
  'a-favor': 'like',
  misto: null,
  contra: 'dislike',
}

/** Where "Isso conta" starts after a Nota (#1542): 6 or more is for the
 * film, 5 or less against it. */
export const sideOfRating = (rating: number): StatementSide => (rating >= 6 ? 'a-favor' : 'contra')

/** The side of a Declarado she already wrote. */
export const sideOfReaction = (reaction: 'love' | 'like' | 'dislike' | 'hate' | null): StatementSide =>
  reaction === null ? 'misto' : reaction === 'love' || reaction === 'like' ? 'a-favor' : 'contra'

/** A Nota this low offers the Veto of the film beside the Declarado
 * (#1542). */
export const VETO_OFFER_MAX = 3

const FILM_ACTION_RATING = /^(?:[1-9]|10)$/
const FACT_ID = /^[a-z_]+:[\w-]+$/

type FilmActionReader = (form: FilmActionInput) => FilmAction | null

const FILM_ACTION_READERS: Record<(typeof FILM_ACTIONS)[number], FilmActionReader> = {
  nota: (form) => {
    const rating = form.rating?.trim() || undefined
    const replaces = form.replaces?.trim() || undefined
    if (!rating || !FILM_ACTION_RATING.test(rating)) return null
    if (replaces !== undefined && !FACT_ID.test(replaces)) return null
    return { kind: 'rate', rating: Number(rating), replaces }
  },
  vetar: (form) => ({
    kind: 'veto',
    text: form.text?.trim() || NEVER_AGAIN,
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
}

/** The form's action, or null when a field is missing or holds what the
 * page never sends. */
export function parseFilmAction(form: FilmActionInput): FilmAction | null {
  const kind = oneOf(FILM_ACTIONS, form.action?.trim() || undefined)
  return kind ? FILM_ACTION_READERS[kind](form) : null
}

/** What happened, in `?feito=`. */
const FILM_NOTICES = [
  'nota',
  'vetado',
  'veto-removido',
  'declarado',
  // On her Lista do filmes, or off it (#970).
  'na-lista',
  'fora-da-lista',
  // It was there already: nothing changed.
  'igual',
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
] as const
export type FilmRefusal = (typeof FILM_REFUSALS)[number]

const isFilmNotice = within(FILM_NOTICES)
const isFilmRefusal = within(FILM_REFUSALS)

/** The film page's query: what the last form did, or why not. */
export const filmSearch = (search: Record<string, unknown>) => ({
  feito: isFilmNotice(search.feito) ? search.feito : undefined,
  erro: isFilmRefusal(search.erro) ? search.erro : undefined,
})

/** Where the film page's forms post. */
export const filmActionPath = (film: string) => `/filme/${encodeURIComponent(film)}/acao`

/** The Declarado a Já vi, mas reveria writes (the engine's `REWATCH_TEXT`,
 * #401): the page reads it to know the film is marked. */
export const REWATCH_STATEMENT = 'já vi, mas reveria'

// The Stremio add-on (#698), as the pages and the server share it: the add-on's address from a token, the form that
// connects, disconnects and answers a Pergunta do Stremio, and where each answer goes back. Nothing here imports the
// engine.
//
// The token is shown once, right after "Conectar ao Stremio": the answer carries it in the fragment
// (`#stremio-link=<token>`), which the browser never sends back, so no server log sees it; the page reads it and puts
// the fragment back to `#stremio`.

/** The add-on's manifest on this site. */
export const stremioManifest = (origin: string, token: string) => `${origin}/stremio/${token}/manifest.json`

/** The link that opens Stremio's install screen for the add-on. */
export const stremioInstall = (origin: string, token: string) => stremioManifest(origin, token).replace(/^https?:/, 'stremio:')

/** The fragment that brings the token to the page, once. */
export const STREMIO_LINK_FRAGMENT = 'stremio-link='

/** The token in a page's fragment (`location.hash`), or null. */
export const tokenOfHash = (hash: string): string | null => {
  const prefix = `#${STREMIO_LINK_FRAGMENT}`
  if (!hash.startsWith(prefix)) return null
  const token = hash.slice(prefix.length)
  return /^[\w-]{20,}$/.test(token) ? token : null
}

/** Where the Stremio forms of a Pessoa post. */
export const stremioAction = (slug: string) => `/pessoas/${slug}/stremio`

/** What the page hears back in `?stremio=`. */
const STREMIO_ANSWERS = [
  'conectado',
  'desconectado',
  'respondido',
  'nao-viu',
  // Another Dono's add-on is hers to make.
  'outra-dona',
  'sem-pergunta',
  'indisponivel',
  'falha',
] as const
export type StremioAnswer = (typeof STREMIO_ANSWERS)[number]
export const isStremioAnswer = within(STREMIO_ANSWERS)

/** Where the form came from: the home or her page. */
const BACKS = ['inicio', 'pagina'] as const
type Back = (typeof BACKS)[number]

export type StremioFormAction = { kind: 'connect' } | { kind: 'disconnect' } | { kind: 'answer'; film: string; rating: number | null; back: Back }

/** The form as an action; null for one the page does not send. */
export function parseStremioAction(form: StremioFormInput): StremioFormAction | null {
  const kind = form.action
  if (kind === 'conectar') return { kind: 'connect' }
  if (kind === 'desconectar') return { kind: 'disconnect' }
  if (kind !== 'responder') return null
  const film = form.film?.trim() || undefined
  if (film === undefined || !/^tt\d+$/.test(film)) return null
  const back = oneOf(BACKS, form.back?.trim() || undefined) ?? 'pagina'
  if (form.unseen === 'sim') return { kind: 'answer', film, rating: null, back }
  const rating = Number(form.rating?.trim() || undefined)
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return null
  return { kind: 'answer', film, rating, back }
}

/** Her page: Meu gosto for the logged-in Dono herself. */
export const pageOf = (slug: string, viewer: string) => (slug === viewer ? '/meu-gosto' : `/pessoas/${slug}`)

/** Where an answer goes back to, at the Stremio ficha or the home's
 * questions. */
export const stremioBack = (slug: string, viewer: string, answer: StremioAnswer, back: Back = 'pagina') =>
  back === 'inicio' ? `/?stremio=${answer}#stremio` : `${pageOf(slug, viewer)}?stremio=${answer}#stremio`

// Como o app escolhe (#1000, map #985): a screen of Meu gosto where the logged-in Pessoa sets, for herself, the
// Candidate minimums (films and series), the weight of each elo and the bonuses. The elo weights took the place of
// the Ajuste (#1300): they weigh only her own Evidências, and a Dono sets them for a Pessoa she keeps too
// (`?pessoa=`). It posts to `POST /meu-gosto/como-escolhe/enviar` (the whole form, or `acao=padrao` for "Voltar ao
// padrão") and hears back in `?feito=` or `?erro=`. Shared by the page and the server, so nothing here imports the
// engine.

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
export const choicePathOf = (person?: string) => (person === undefined ? CHOICE_PATH : `${CHOICE_PATH}?pessoa=${encodeURIComponent(person)}`)

export const choiceBack = (answer: { done: ChoiceDone } | { refusal: ChoiceRefusal }, person?: string) => {
  const path = choicePathOf(person)
  const joint = path.includes('?') ? '&' : '?'
  return 'done' in answer ? `${path}${joint}feito=${answer.done}` : `${path}${joint}erro=${answer.refusal}`
}

/** The elos the screen weighs, the engine's `[path.weight]` keys. */
export const CHOICE_LINKS = ['director', 'writer', 'cast', 'cinematography', 'producer', 'series', 'creator', 'genre'] as const
export type ChoiceLink = (typeof CHOICE_LINKS)[number]

/** The Pessoa the post is for, when not the poster herself. */
export const choicePersonOf = (form: ChoiceSettingsInput) => form.person?.trim() || undefined

/** The minimum IMDb ratings the screen offers, from 5 to 9. */
export const RATING_STEPS = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9] as const

/** The minimum votes it offers. The Catálogo has the titles with 100 or
 * more. */
export const VOTE_STEPS = [100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000] as const

/** The multiples of the default an elo or a bonus takes. */
export const WEIGHT_STEPS = [0, 0.5, 1, 1.5, 2] as const

/** A field's name: `film-min_rating`, `link-director`, `bonus-era`. */
export const minimumField = (kind: 'film' | 'show', key: 'min_rating' | 'min_votes') => `${kind}-${key}`
export const linkField = (link: string) => `link-${link}`
export const bonusField = (bonus: Bonus) => `bonus-${bonus}`

/** A step's value as the form sends it: four places at most. */
export const stepValue = (value: number) => String(Math.round(value * 10_000) / 10_000)

/** The form's numbers, as the engine takes them: every field the form
 * has, by part; `defaults` gives the elos and bonuses to read. A field that
 * is not a number is left out (the default). */
export const parseChoiceForm = (form: ChoiceSettingsInput, defaults: ChoiceValues): ChoiceSettings => {
  const number = (name: string) => {
    const value = form.settings[name]?.[0]?.trim() || undefined
    if (value === undefined) return undefined
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  const part = (entries: ReadonlyArray<readonly [string, number | undefined]>) =>
    Object.fromEntries(entries.filter((entry): entry is [string, number] => entry[1] !== undefined))
  const minimums = (kind: 'film' | 'show') =>
    part([
      ['min_rating', number(minimumField(kind, 'min_rating'))],
      ['min_votes', number(minimumField(kind, 'min_votes'))],
    ])
  return {
    film: minimums('film'),
    show: minimums('show'),
    links: part(Object.keys(defaults.links).map((link) => [link, number(linkField(link))])),
    bonuses: part((Object.keys(defaults.bonuses) as Bonus[]).map((bonus) => [bonus, number(bonusField(bonus))])),
  }
}

/** Whether the post is "Voltar ao padrão". */
export const isReset = (form: ChoiceSettingsInput) => form.action?.trim() === 'padrao'

// What a Pessoa's page can ask (`POST /pessoas/<slug>/acao`) and what it hears back in its query: `?feito=<notice>`
// or `?erro=<refusal>`. Shared by the page and the server (`platform/people.ts`), so nothing here imports the engine.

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
// A Nota as the forms give it: 1 to 10 with "/10" (#268), or the engine's own 0,5 to 5.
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
  if (group !== undefined) return { kind: 'veto', text, target: group, group: true }
  if (!target || !ID.test(target)) return null
  return { kind: 'veto', text, target, group: false }
}

const skip: Reader = (form) => {
  const text = form.text?.trim() || undefined
  return text ? { kind: 'skip', text, subject: form.subject?.trim() || undefined } : null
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
    return read?.kind === 'veto' ? { kind: 'edit', what, id, text: read.text, target: read.target } : null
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
  return keeper && /^[\w-]+$/.test(keeper) ? { kind: 'dropKeeper', keeper } : null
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
  return films.every((film) => /^tt\d+$/.test(film)) ? { kind: 'favorites', films } : null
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
  return year && /^\d{4}$/.test(year) ? { kind: 'birthYear', birthYear: Number(year) } : null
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
export const isAccessAction = (action: PersonAction) => action.kind === 'grant' || action.kind === 'revoke'

/** What is wrong with one field of a form, for the page to mark it before
 * the post (#268): `required`, empty; `id`, not a tt… or Q…; `film`, not a
 * tt…; `rating`, off the scale; `target`, a Veto with neither an id nor a
 * tag group; `both`, a Veto with both; `reaction`, a reaction with no
 * target to react to; `unpicked`, a name typed in the target's search and
 * no result picked (#447). */
export type FieldProblem = {
  field: string
  problem: 'required' | 'id' | 'film' | 'rating' | 'target' | 'reaction' | 'both' | 'unpicked'
}

const statementProblem = (form: PersonActionInput): FieldProblem | null => {
  const target = form.target?.trim() || undefined
  if (!form.text?.trim()) return { field: 'texto', problem: 'required' }
  if (target !== undefined && !ID.test(target)) return { field: 'alvo', problem: 'id' }
  if (form.reaction?.trim() && target === undefined) return { field: 'alvo', problem: 'reaction' }
  return null
}

const PROBLEMS: Partial<Record<(typeof PERSON_ACTIONS)[number], (form: PersonActionInput) => FieldProblem | null>> = {
  declarar: statementProblem,
  relatar: statementProblem,
  visto: (form) => {
    const film = form.film?.trim() || undefined
    const rating = form.rating?.trim() || undefined
    if (!film) return { field: 'filme', problem: 'required' }
    if (!/^tt\d+$/.test(film)) return { field: 'filme', problem: 'film' }
    if (rating !== undefined && !RATING.test(rating)) return { field: 'nota', problem: 'rating' }
    return null
  },
  vetar: (form) => {
    const target = form.target?.trim() || undefined
    if (form.group?.trim()) return target === undefined ? null : { field: 'alvo', problem: 'both' }
    if (target === undefined) return { field: 'alvo', problem: 'target' }
    return ID.test(target) ? null : { field: 'alvo', problem: 'id' }
  },
  editar: (form) => {
    const what = oneOf(REMOVABLE, form.what?.trim() || undefined)
    if (what === 'seen') {
      const rating = form.rating?.trim() || undefined
      return rating !== undefined && !RATING.test(rating) ? { field: 'nota', problem: 'rating' } : null
    }
    if (what === 'veto') return PROBLEMS.vetar?.(form) ?? null
    return statementProblem(form)
  },
  responder: (form) => (form.text?.trim() ? null : { field: 'texto', problem: 'required' }),
  'dar-acesso': (form) => (form.email?.trim() ? null : { field: 'email', problem: 'required' }),
  renomear: (form) => (form.name?.trim() ? null : { field: 'nome', problem: 'required' }),
  nascimento: (form) => (form.remove?.trim() || form.year?.trim() ? null : { field: 'ano', problem: 'required' }),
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
  if (form.filmSearch?.trim() && !form.film?.trim()) return { field: 'filme', problem: 'unpicked' }
  if (form.targetSearch?.trim() && !form.target?.trim() && !form.group?.trim()) return { field: 'alvo', problem: 'unpicked' }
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

const PROBLEM_KINDS = ['required', 'id', 'film', 'rating', 'target', 'reaction', 'both', 'unpicked'] as const

/** A field problem as `?campo=` carries it: `alvo:target`. */
export const problemParam = ({ field: name, problem }: FieldProblem) => `${name}:${problem}`

/** `?campo=` read back; undefined when it is not one. */
export function readProblemParam(value: unknown): FieldProblem | undefined {
  if (typeof value !== 'string') return undefined
  const [name, problem] = value.split(':')
  const kind = oneOf(PROBLEM_KINDS, problem)
  return name && /^[a-z]+$/.test(name) && kind ? { field: name, problem: kind } : undefined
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
const factIdParam = (value: unknown) => (typeof value === 'string' && /^[a-z_]+:[\w-]+$/.test(value) ? value : undefined)

/** The query of a Pessoa's page and Meu gosto: what the last form did
 * (`feito`, `erro`), where (`em`) and, refused, the field it was
 * (`campo`); before the JavaScript, the item open for editing
 * (`editar`); after an edit, the item it saved (`item`). */
export const personSearch = (search: Record<string, unknown>) => ({
  feito: isPersonNotice(search.feito) ? search.feito : undefined,
  erro: isPersonRefusal(search.erro) ? search.erro : undefined,
  em: typeof search.em === 'string' && /^[a-z-]+$/.test(search.em) ? search.em : undefined,
  // Kept as the text it came as: the router writes the query back from
  // what this gives. `readProblemParam` reads it.
  campo: readProblemParam(search.campo) === undefined ? undefined : (search.campo as string),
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
// Fields (PT, as the other forms): `nome`, `apelidos` (separated by commas), `dono` (checkbox, `sim`), `email` and,
// for who is no Dono, `nascimento`, a child's birth year (#1222).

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
  const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined)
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
export function parseNewPerson(form: PersonCreateInput): NewPersonForm | 'nome' | 'email' | 'nascimento' {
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

// "Restaurar de um pacote" (#642), beside "Baixar meus dados" on Meu
// gosto: the upload posts to `RESTORE_PATH`, which comes back with the
// preview's token (`?restaurar=`), then with what the confirm did
// (`?restauro=`, `?restauro-erro=`). Shared by the page and the server.

export const RESTORE_PATH = '/meus-dados/restaurar'

/** Why a restore did not go through, in `?restauro-erro=`. */
const RESTORE_REFUSALS = ['sem-arquivo', 'nao-e-pacote', 'versao', 'sem-conta', 'expirou', 'falha', 'indisponivel'] as const

export type RestoreRefusal = (typeof RESTORE_REFUSALS)[number]

/** A preview's token: what `crypto.randomUUID` gives. */
const TOKEN = /^[0-9a-f-]{36}$/u

/** Meu gosto's search params of the restore. */
export const restoreSearch = (search: Record<string, unknown>) => ({
  restaurar: typeof search.restaurar === 'string' && TOKEN.test(search.restaurar) ? search.restaurar : undefined,
  restauro: search.restauro === 'feito' ? ('feito' as const) : undefined,
  'restauro-erro': within(RESTORE_REFUSALS)(search['restauro-erro']) ? search['restauro-erro'] : undefined,
})

// What the Diário's forms post (`POST /diario/enviar`, #593) and what the page hears back in its query: `?feito=`
// what was done, or `?erro=` why not. Shared by the page and the server (`platform/feed.ts`), so nothing here imports
// the engine.

/** What an entry says, as the engine takes it (`diaryAdd`, `diaryEdit`). */
export type DiaryFields = {
  /** `YYYY-MM-DD`; `null` when she does not remember; absent for today on
   * a new entry and for no change on an edit. */
  readonly watched?: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string | null
  readonly spoiler: boolean
  readonly visibility: 'public' | 'private'
}

/** One post of the Diário: register a film, edit an entry, remove one. The
 * page she was on comes back with the answer. */
export type DiaryPost =
  | { kind: 'add'; film: string; page: number; fields: DiaryFields }
  | { kind: 'edit'; id: string; page: number; fields: DiaryFields }
  | { kind: 'remove'; id: string; page: number }

const FILM = /^tt\d+$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
/** The day as the form shows it (#923): dd/mm/aaaa, whatever the
 * browser's language, not the browser's own date field. */
const BR_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/

/** A day of the calendar, `YYYY-MM-DD`, from dd/mm/aaaa or ISO; undefined
 * when it is neither or no such day (31/02). */
function dayOf(text: string): string | undefined {
  const br = BR_DAY.exec(text)
  const iso = br ? `${br[3]}-${br[2]?.padStart(2, '0')}-${br[1]?.padStart(2, '0')}` : text
  if (!DAY.test(iso)) return undefined
  const date = new Date(`${iso}T00:00:00Z`)
  return date.toISOString().slice(0, 10) === iso ? iso : undefined
}

/** `YYYY-MM-DD` as the form shows it: dd/mm/aaaa. */
export const brDay = (iso: string): string => {
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}
const DIARY_FORM_RATING = /^(?:[1-9]|10)\/10$/

/** Entries on a page of her Diário. */
export const DIARY_PAGE_SIZE = 20

/** Her Diário's page, with an entry's form open (`editar`). */
export const diaryHref = ({ page = 1, editing }: { page?: number; editing?: string }): string => {
  const query = new URLSearchParams()
  if (editing) query.set('editar', editing)
  if (page > 1) query.set('pagina', String(page))
  const text = query.toString()
  return `/diario${text ? `?${text}` : ''}${editing ? `#entrada-${editing}` : ''}`
}

/** An entry's id: the day it was written and a number. */
export const isDiaryId = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}-\d+$/.test(value)

/** The page of her entries, from `?pagina=`: 1 and up. */
export const diaryPage = (value: unknown): number | undefined => {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^[1-9]\d{0,4}$/.test(text) ? Number(text) : undefined
}

function fieldsOf(form: DiaryInput): DiaryFields | null {
  const typed = form.day?.trim() || undefined
  const day = typed === undefined ? undefined : dayOf(typed)
  const rating = form.rating?.trim() || undefined
  if (typed !== undefined && day === undefined) return null
  if (rating !== undefined && !DIARY_FORM_RATING.test(rating)) return null
  return {
    watched: form.unknownDay === 'sim' ? null : day,
    rating: rating === undefined ? null : Number(rating.split('/')[0]),
    rewatched: form.rewatched === 'sim',
    writeup: form.review?.trim() || null,
    spoiler: form.spoiler === 'sim',
    visibility: form.visibility === 'privada' ? 'private' : 'public',
  }
}

/** The post, or null when a field holds what the page never sends. */
export function parseDiaryForm(form: DiaryInput): DiaryPost | null {
  const page = diaryPage(form.page?.trim()) ?? 1
  const film = form.film?.trim() || undefined
  const id = form.id?.trim() || undefined
  switch (form.action) {
    case 'registrar': {
      const fields = fieldsOf(form)
      if (film === undefined || !FILM.test(film) || fields === null) return null
      return { kind: 'add', film, page, fields }
    }
    case 'editar': {
      const fields = fieldsOf(form)
      if (!isDiaryId(id) || fields === null) return null
      return { kind: 'edit', id, page, fields }
    }
    case 'apagar':
      return isDiaryId(id) ? { kind: 'remove', id, page } : null
    default:
      return null
  }
}

/** What went through, in `?feito=`. */
const DIARY_NOTICES = ['registrado', 'editado', 'apagado'] as const
export type DiaryNotice = (typeof DIARY_NOTICES)[number]
export const isDiaryNotice = within(DIARY_NOTICES)

/** Why not, in `?erro=`. */
const DIARY_REFUSALS = [
  // A field holds what the engine refuses: a day still to come, say.
  'pedido',
  // The film is not in the Catálogo, or the entry is gone.
  'alvo',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type DiaryRefusal = (typeof DIARY_REFUSALS)[number]
export const isDiaryRefusal = within(DIARY_REFUSALS)

// Curtidas and Comentários públicos on a page (#602, map #459): what their forms post (`REACTIONS_SEND_PATH`) and
// what the page hears back in `?reacao=`. The read a page's loader makes is in `households.ts`. An entry of the
// Diário has them on `/u/<handle>/diario/<id>`; a Lista (#596) takes them with `readReactions` in its loader and
// `<Reactions>` on its page. Shared by the pages and the server (`platform/feed.ts`), so nothing here imports the
// engine outside a handler.

/** Where the forms of Curtidas and comments post. */
export const REACTIONS_SEND_PATH = '/reacoes/enviar'

/** The public page of an entry of her Diário. */
export const diaryEntryPath = (handle: string, id: string) => `/u/${encodeURIComponent(handle)}/diario/${encodeURIComponent(id)}`

/** The public page of a film she watched, from her Perfil's "Já viu"
 * (#1682, map #1676). */
export const watchedPath = (handle: string, film: string) => `/u/${encodeURIComponent(handle)}/viu/${encodeURIComponent(film)}`

/** An item a Curtida or a comment is about: `diary:<id>`, `list:<id>` or
 * `seen:<slug>.<tconst>`, a film she watched (#1678). */
const TARGET = /^(?:(?:diary|list):[0-9a-z-]+|seen:[0-9a-z-]+\.[0-9a-z]+)$/

const isReactionTarget = (value: unknown): value is string => typeof value === 'string' && TARGET.test(value)

/** A comment's id: the day it was written and a number. */
const isCommentId = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}-\d+$/.test(value)

/** A path of this site to go back to, with no query: never another
 * site's (`//host`). */
const BACK = /^\/(?!\/)[\w.~/-]*$/

/** One post: a Curtida, its undoing, a comment, its edit, its removal. The
 * page it came from (`back`) is where the answer goes. */
export type ReactionPost =
  | { kind: 'heart' | 'unheart'; target: string; back: string }
  | { kind: 'comment'; target: string; text: string; back: string }
  | { kind: 'edit'; id: string; text: string; back: string }
  | { kind: 'remove'; id: string; back: string }

/** The post, or null when a field holds what the page never sends. */
export function parseReactionForm(form: ReactionsInput): ReactionPost | null {
  const back = form.back?.trim() || undefined
  if (back === undefined || !BACK.test(back)) return null
  const target = form.target?.trim() || undefined
  const id = form.id?.trim() || undefined
  // The engine says what an empty or too long text is.
  const text = form.text ?? ''
  switch (form.action) {
    case 'curtir':
    case 'descurtir':
      return isReactionTarget(target)
        ? {
            kind: form.action === 'curtir' ? 'heart' : 'unheart',
            target,
            back,
          }
        : null
    case 'comentar':
      return isReactionTarget(target) ? { kind: 'comment', target, text, back } : null
    case 'editar-comentario':
      return isCommentId(id) ? { kind: 'edit', id, text, back } : null
    case 'apagar-comentario':
      return isCommentId(id) ? { kind: 'remove', id, back } : null
    default:
      return null
  }
}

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
export const commentParam = (value: unknown): string | undefined => (isCommentId(value) ? value : undefined)

/** Where a post goes back: the page, with the answer and the comment
 * whose form stays open, at the hearts or the comments. */
export function reactionsHref(back: string, { answer, editing, at }: { answer?: ReactionAnswer; editing?: string; at?: string } = {}): string {
  const query = new URLSearchParams()
  if (answer) query.set('reacao', answer)
  if (editing) query.set('comentario', editing)
  const text = query.toString()
  return `${back}${text ? `?${text}` : ''}${at ? `#${at}` : ''}`
}

/** `<kind>:<id>` when it is an item Curtidas and comments are about, else
 * null. */
export const reactionTarget = (value: unknown): string | null => (isReactionTarget(value) ? value : null)

// Continuar assistindo (#520): the forms that mark a Pessoa's episodes (`POST /series/marcar`) and what the page
// hears back in its query. Shared by the pages and the server (`platform/show-progress.ts`), so nothing here imports
// the engine.

/** Where the title page (#529) lists a show's seasons: a marking made
 * there comes back to it. */
export const SEASONS_ANCHOR = 'temporadas'

/** Where every marking form posts. */
export const SHOW_MARK_PATH = '/series/marcar'

const EPISODE = /^tt\d+$/
const WHERE = ['inicio', 'pessoa', 'titulo'] as const

/** The page a form comes back to: the home, her page, or the show's
 * title page (#529). */
export type ShowFormWhere = (typeof WHERE)[number]

/** What a marking form asks: every episode of the show up to `upTo` (with
 * `now`, "Vi": the one she just watched, dated today), or taking out the
 * ones a marking just marked (the undo). Whose list it is the form says
 * apart: a Pessoa's (`ShowAction`) or a Casa's (#526, its address). */
export type ShowMarking = { kind: 'mark'; show: string; upTo: string; now: boolean } | { kind: 'undo'; show: string; episodes: string[] }

/** A marking of a Pessoa's list. */
export type ShowAction = ShowMarking & { person: string }

/** The form's marking, or null when a field is missing or wrong. */
export function parseShowMarking(form: ShowActionInput): ShowMarking | null {
  const show = form.show?.trim() || undefined
  if (!show || !EPISODE.test(show)) return null
  if (form.action?.trim() === 'desfazer') {
    const episodes = [...new Set(form.episodes.map((value) => value.trim()).filter(Boolean))]
    return episodes.length > 0 && episodes.every((e) => EPISODE.test(e)) ? { kind: 'undo', show, episodes } : null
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

/** The form's action on her list, or null when a field is missing or
 * wrong. */
export function parseShowAction(form: ShowActionInput): ShowAction | null {
  const person = form.person?.trim() || undefined
  const marking = parseShowMarking(form)
  return person && marking ? { ...marking, person } : null
}

/** The page the form names (`voltar`); her page by default. */
export const whereOf = (form: ShowActionInput): ShowFormWhere => oneOf(WHERE, form.back?.trim() || undefined) ?? 'pessoa'

/** The address of the page a form comes back to. */
export const showPagePath = (where: ShowFormWhere, person: string, self: boolean, show: string) => {
  if (where === 'inicio') return '/'
  return where === 'titulo' ? titlePath(show, 'show') : personPath(person, self)
}

/** What the last marking did, as the query says it. */
export type ShowDone = { kind: 'marked'; show: string; episodes: string[] } | { kind: 'undone'; show: string } | { kind: 'refused'; show: string }

const RESULTS = ['marcado', 'desfeito', 'recusado'] as const

/** The query a marking comes back with: `serie`, `resultado` and, for a
 * marking, the episodes it marked (`marcados`), which its undo takes out. */
export function showDoneQuery(done: ShowDone): Record<string, string> {
  const result = {
    marked: 'marcado',
    undone: 'desfeito',
    refused: 'recusado',
  } as const
  return {
    serie: done.show,
    resultado: result[done.kind],
    ...(done.kind === 'marked' && { marcados: done.episodes.join(',') }),
  }
}

/** The query's part a page with the list keeps (`validateSearch`); every
 * key optional, so a link to the page needs none. */
export type ShowSearch = {
  serie?: string
  resultado?: (typeof RESULTS)[number]
  marcados?: string
}

export const showSearch = (search: Record<string, unknown>): ShowSearch => ({
  serie: typeof search.serie === 'string' && EPISODE.test(search.serie) ? search.serie : undefined,
  resultado: oneOf(RESULTS, typeof search.resultado === 'string' ? search.resultado : undefined),
  marcados: typeof search.marcados === 'string' && /^(?:tt\d+(?:,tt\d+)*)?$/.test(search.marcados) ? search.marcados : undefined,
})

/** `showSearch` read back as what happened; undefined for none. */
export function readShowDone(search: ShowSearch): ShowDone | undefined {
  const { serie: show, resultado, marcados } = search
  if (show === undefined || resultado === undefined) return undefined
  if (resultado === 'desfeito') return { kind: 'undone', show }
  if (resultado === 'recusado') return { kind: 'refused', show }
  return {
    kind: 'marked',
    show,
    episodes: marcados ? marcados.split(',') : [],
  }
}

// The Moderação forms (#604, map #459) and what a page says after one: `?moderacao=<notice>` or
// `?moderacao-erro=<refusal>`. The Denunciar and Bloquear of a Perfil, the Denunciar of a Comentário público and an
// admin's Ocultar of it (#602), the Desbloquear of Meu gosto and the admins' answers to a Denúncia all post to
// `/moderacao/acao`, which goes back to the page in `voltar`. Client-safe: the pages and the form route use it.

/** Where every Moderação form posts. */
export const MODERATION_ACTION = '/moderacao/acao'

/** Bloqueados, under Amigos (#993): where a Bloquear and a Desbloquear
 * land, since the Perfil she blocked is gone for her. */
export const BLOCKED_PATH = '/amigos/bloqueados'

/** A public Perfil's address (#594). */
export const profilePath = (handle: string) => `/u/${encodeURIComponent(handle)}`

/** The reasons of a Denúncia, in the dialog's order: the engine's
 * `FLAG_REASONS` (a test checks they match), here for the browser. */
export const FLAG_REASONS = ['spam', 'harassment', 'hate', 'sexual', 'spoiler', 'other'] as const satisfies readonly FlagReason[]

/** Each reason as the dialog, the queue and the notice of an Oculto say
 * it. */
export const FLAG_REASON_LABELS: Readonly<Record<FlagReason, string>> = {
  spam: 'Spam',
  harassment: 'Assédio',
  hate: 'Discurso de ódio',
  sexual: 'Conteúdo sexual',
  spoiler: 'Spoiler sem aviso',
  other: 'Outro',
}

/** What a form did. */
const MODERATION_NOTICES = ['denunciado', 'bloqueado', 'desbloqueado', 'ocultado', 'mantido', 'perfil-ocultado', 'item-ocultado'] as const
export type ModerationNotice = (typeof MODERATION_NOTICES)[number]
const isModerationNotice = within(MODERATION_NOTICES)

/** Why a form did nothing: a request the page never sends, a reason
 * "outro" without a text, a target gone or no longer seen, and the
 * engine's failures (`form-post.ts`). */
const MODERATION_REFUSALS = ['pedido', 'texto', 'sumiu', 'indisponivel', 'falha'] as const
export type ModerationRefusal = (typeof MODERATION_REFUSALS)[number]
const isModerationRefusal = within(MODERATION_REFUSALS)

/** The page's notice or refusal, from its query. */
export const moderationSearch = (search: Record<string, unknown>) => ({
  moderacao: isModerationNotice(search.moderacao) ? search.moderacao : undefined,
  'moderacao-erro': isModerationRefusal(search['moderacao-erro']) ? search['moderacao-erro'] : undefined,
})

/** A form's request. */
export type ModerationAction =
  | { kind: 'flag'; target: string; reason: FlagReason; text?: string }
  | { kind: 'block' | 'unblock'; handle: string }
  | { kind: 'hide' | 'dismiss' | 'profile-hide'; id: string }
  | { kind: 'hide-target'; target: string; reason: FlagReason }

const MODERATION_FORM_TARGET = /^[a-z]+:[^\s/]+$/
const HANDLE = /^[a-z0-9-]+$/
const FLAG_ID = /^[0-9]+$/

const matching = (value: string | undefined, pattern: RegExp) => (value !== undefined && pattern.test(value) ? value : undefined)

type Parse = (form: ModerationActionInput) => ModerationAction | undefined

/** A target and a reason: a Denúncia, or an admin's Ocultar of an item. */
const aboutTarget = (form: ModerationActionInput) => {
  const target = matching(form.target?.trim() || undefined, MODERATION_FORM_TARGET)
  const reason = oneOf(FLAG_REASONS, form.reason?.trim() || undefined)
  return target === undefined || reason === undefined ? undefined : { target, reason }
}

const onProfile =
  (kind: 'block' | 'unblock'): Parse =>
  (form) => {
    const handle = matching(form.profile?.trim() || undefined, HANDLE)
    return handle === undefined ? undefined : { kind, handle }
  }

const onFlag =
  (kind: 'hide' | 'dismiss' | 'profile-hide'): Parse =>
  (form) => {
    const id = matching(form.report?.trim() || undefined, FLAG_ID)
    return id === undefined ? undefined : { kind, id }
  }

/** Each `acao` the pages send, and how to read the rest of its form. */
const PARSERS: Readonly<Record<string, Parse>> = {
  denunciar: (form) => {
    const about = aboutTarget(form)
    const text = form.text?.trim() || undefined
    return about && { kind: 'flag', ...about, ...(text && { text }) }
  },
  'ocultar-item': (form) => {
    const about = aboutTarget(form)
    return about && { kind: 'hide-target', ...about }
  },
  bloquear: onProfile('block'),
  desbloquear: onProfile('unblock'),
  ocultar: onFlag('hide'),
  manter: onFlag('dismiss'),
  'ocultar-perfil': onFlag('profile-hide'),
}

/** The form as an action; undefined for a form the pages never send. */
export function parseModeration(form: ModerationActionInput): ModerationAction | undefined {
  const acao = form.action?.trim() || undefined
  return acao !== undefined && Object.hasOwn(PARSERS, acao) ? PARSERS[acao]?.(form) : undefined
}

/** The pages a Moderação form goes back to: a Perfil, and the pages of an
 * entry of her Diário, of a Lista and of a film she watched (#1682), whose
 * comments it reports (#602), and Bloqueados (#993). */
const MODERATION_FORM_BACK = /^\/(?:meu-gosto|operacoes|amigos\/bloqueados|u\/[a-z0-9-]+(?:\/(?:diario|lista|viu)\/[0-9a-z-]+)?)$/

/** The page in `voltar`, when it is one of them; Meu gosto otherwise. */
export const moderationBack = (form: ModerationActionInput): string => {
  const back = form.back?.trim() || undefined
  return back !== undefined && MODERATION_FORM_BACK.test(back) ? back : '/meu-gosto'
}
