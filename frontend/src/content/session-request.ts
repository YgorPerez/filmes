import type { DebridService } from '@filmes/finder/administration'
import type { FeedbackActionCommand } from './session-mutations'
import { within, oneOf } from './form-fields'
import { sessionPath } from './paths'
import { PROGRAM_SAVE_REFUSALS } from './gallery-search'
import type { SessionRequestEditForm } from './request-form'
import type {
  HouseholdCreateInput,
  HouseholdActionInput,
  HouseholdListInput,
  HouseholdCollectionInput,
} from '#/content/lists'

// What the Feedback form posts (`POST /feedback/<sessao>/enviar`) and what the form hears back in its query when
// refused: `/sessoes/<sessao>/contar?erro=<refusal>`. Shared by the page and the server (`platform/sessions.ts`), so
// nothing here imports the engine.
//
// Fields (PT, as the other forms): `filme` is a film of the Recomendação (its tt…), `outro` (then `busca`, a title or
// an IMDb id) or `nada` ("não vimos nada"); per Presente, `reacao.<slug>` is `nota:<1…10>` (the 1 to 10 of the
// Cartaz's Já vi, #272, halved to the engine's 0,5 to 5) or `relato:<gostou|neutro|nao-gostou>` (empty: no reaction)
// and `comentario.<slug>` what she thought. `corrigir=sim` replaces a told Session's Feedback (#344). In a Sessão of
// séries, `episodio.<tt da série>` is the episode they stopped at (#523).

/** The Relato levels the form offers, by their value in the form. */
export const REPORT_CHOICES = {
  gostou: 'gostou',
  neutro: 'neutro',
  'nao-gostou': 'não gostou',
} as const
type ReportChoice = keyof typeof REPORT_CHOICES

/** The Notas the form offers: 1 to 10, as on the Cartaz's Já vi (#272). */
const RATING_CHOICES = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
] as const

/** A Nota of 1 to 10 on the engine's 0,5 to 5: 9 is "4,5". */
const engineRating = (value: string) =>
  String(Number(value) / 2).replace('.', ',')

/** A Presente's reaction, as the form says it. */
export type FeedbackReaction =
  | { person: string; kind: 'rating'; rating: string; comment?: string }
  | { person: string; kind: 'report'; level: string; comment?: string }

/** The Feedback the Dono sent: the chosen film (an id or what she typed in
 * the search; null is "não vimos nada") and the reactions. */
export type FeedbackForm = {
  film: string | null
  reactions: FeedbackReaction[]
  /** It corrects a told Session (#344). */
  correct?: boolean
  attendees?: string[]
  /** With a Série de TV chosen, the episode they stopped at (#523). */
  upTo?: string
}

/** Why not, in `?erro=`. */
const FEEDBACK_REFUSALS = [
  // No film chosen, or "outro título" with nothing typed.
  'filme',
  // A comment with no Nota or Relato from that Pessoa.
  'comentario',
  // "Não vimos nada" with a reaction.
  'nada',
  // No film in the Catalog by that name.
  'desconhecido',
  // More than one film by that name.
  'ambiguo',
  // A field holds what the form does not offer.
  'pedido',
  // The Session is not open any more (another tab sent its Feedback).
  'fechada',
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type FeedbackRefusal = (typeof FEEDBACK_REFUSALS)[number]

const isRating = (value: string) =>
  (RATING_CHOICES as readonly string[]).includes(value)
const isReport = (value: string): value is ReportChoice =>
  Object.hasOwn(REPORT_CHOICES, value)

type FeedbackInput = FeedbackActionCommand['data']
const response = (form: FeedbackInput, key: string) =>
  form.responses[key]?.[0]?.trim() || undefined
export const feedbackAttendees = (form: FeedbackInput) => [
  ...new Set(form.attendees.map((person) => person.trim()).filter(Boolean)),
]

const REACTION = 'reacao.'
const COMMENT = 'comentario.'

/** The Presentes named by the form's fields, in the form's order. */
function peopleIn(form: FeedbackInput): string[] {
  const people = new Set<string>()
  for (const key of Object.keys(form.responses))
    for (const prefix of [REACTION, COMMENT])
      if (key.startsWith(prefix) && key.length > prefix.length)
        people.add(key.slice(prefix.length))
  return [...people]
}

/** Each Presente's reaction and comment, as a correction fills the form. */
export type FeedbackDraft = Readonly<
  Record<string, { readonly reaction?: string; readonly comment?: string }>
>

type Parsed<A> = { ok: A } | { refused: FeedbackRefusal }

/** One Presente's reaction: absent (a comment alone is refused), a Nota or
 * a Relato. */
function reactionOf(
  form: FeedbackInput,
  person: string,
): Parsed<FeedbackReaction | null> {
  const said = response(form, `${REACTION}${person}`)
  const comment = response(form, `${COMMENT}${person}`)
  if (said === undefined)
    return comment === undefined ? { ok: null } : { refused: 'comentario' }
  const sep = said.indexOf(':')
  const kind = said.slice(0, sep)
  const value = said.slice(sep + 1)
  if (kind === 'nota' && isRating(value))
    return {
      ok: { person, kind: 'rating', rating: engineRating(value), comment },
    }
  if (kind === 'relato' && isReport(value))
    return {
      ok: { person, kind: 'report', level: REPORT_CHOICES[value], comment },
    }
  return { refused: 'pedido' }
}

/** The film chosen: a tt… of the list, "nada" (null) or the search's
 * text. Typing in the search is choosing "outro título", even with no
 * radio. */
function filmOf(form: FeedbackInput): Parsed<string | null> {
  const chosen = form.film?.trim() || undefined
  if (chosen === 'nada') return { ok: null }
  const search = chosen === undefined || chosen === 'outro'
  const film = search ? form.search?.trim() || undefined : chosen
  if (film === undefined) return { refused: 'filme' }
  if (!search && !/^tt\d+$/.test(film)) return { refused: 'pedido' }
  return { ok: film }
}

/** The form's Feedback, or why the page refuses it. The engine checks the
 * rest again (the Presentes, the film in the Catalog). */
export function parseFeedback(form: FeedbackInput): Parsed<FeedbackForm> {
  const reactions: FeedbackReaction[] = []
  for (const person of peopleIn(form)) {
    const reaction = reactionOf(form, person)
    if ('refused' in reaction) return reaction
    if (reaction.ok) reactions.push(reaction.ok)
  }
  const film = filmOf(form)
  if ('refused' in film) return film
  if (film.ok === null && reactions.length > 0) return { refused: 'nada' }
  const upTo =
    film.ok === null ? undefined : response(form, `episodio.${film.ok}`)
  if (upTo !== undefined && !/^tt\d+$/.test(upTo)) return { refused: 'pedido' }
  const correct = form.correct?.trim() === 'sim'
  const attendees = feedbackAttendees(form)
  return {
    ok: {
      film: film.ok,
      reactions,
      ...(correct && { correct }),
      ...(form.attendees.length > 0 && { attendees }),
      ...(upTo !== undefined && { upTo }),
    },
  }
}

export const isFeedbackRefusal = within(FEEDBACK_REFUSALS)

/** A proposed group for a Feedback correction, carried by its form and search. */
export function correctionAttendees(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  return (Array.isArray(value) ? value : [value]).filter(
    (slug): slug is string => typeof slug === 'string' && slug.length > 0,
  )
}

// What the edit form of an open Session (#372, map #369) posts (`POST /sessoes/<id>/pedido/enviar`) and what its page
// hears back: `/sessoes/<id>?feito=regerada` once the Session was redone, or `/sessoes/<id>/pedido?erro=<refusal>`.
// The fields are Nova Sessão's (`session-request.ts`) without the Presentes and the Regra. Shared by the page and the
// server, so nothing here imports the engine.

/** Why not, in `?erro=`. */
const SESSION_REQUEST_REFUSALS = [
  // "Ler" with no sentence, or one longer than the engine reads.
  'frase',
  'frase-longa',
  // Nobody checked.
  'presentes',
  // "De fulano" with no Pessoa, or one who is not among the Presentes.
  'de',
  // A number field holds something else, or out of its range.
  'quantos',
  'duracao',
  'duracao-min',
  'anos',
  'crianca',
  // A Nota mínima off the engine's steps, or votes out of its range (#648).
  'nota',
  'votos',
  // "Parecido com" holds something that is not an IMDb id, or a film the
  // Catálogo does not have.
  'parecido',
  // Só o que temos with no service marked and no Casa to take them from.
  'servicos',
  // "Com" holds something that is not a Wikidata id, or a person with no
  // film in the Catálogo (#650).
  'com',
  // A Pessoa the engine does not know (removed since the page loaded).
  'pessoa',
  // Another value the engine refused.
  'pedido',
  // "Salvar como Programa" (#635): no name, a name taken, nothing marked.
  ...PROGRAM_SAVE_REFUSALS,
  // The Conta has as many open Sessions as `[quotas] open_sessions`
  // allows (#527).
  'limite-sessoes',
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type SessionRequestRefusal = (typeof SESSION_REQUEST_REFUSALS)[number]

export const isSessionRequestRefusal = within(SESSION_REQUEST_REFUSALS)

/** Why not, in `?erro=`: the form's own, and the Session that was told
 * meanwhile (`fechada`) or a Dono who was not there (`ausente`). */
const SESSION_EDIT_REFUSALS = [
  ...SESSION_REQUEST_REFUSALS,
  'fechada',
  'ausente',
] as const
export type SessionEditRefusal = (typeof SESSION_EDIT_REFUSALS)[number]
export const isSessionEditRefusal = within(SESSION_EDIT_REFUSALS)

/** Where the edit form goes back to: the Session's page (`sessionPath`). */
export const sessionEditBack = sessionPath

/** The address the edit form lives at. */
export const sessionEditPath = (id: string) => `${sessionEditBack(id)}/pedido`

// The Casa pages' forms (#487) and what they hear back in the query. The new-Casa form posts to `POST
// /casas/nova/enviar`; a Casa page's forms to `POST /casas/<slug>/acao` with `acao`. Both go back to a page with
// `?feito=<notice>` or `?erro=<refusal>`. Shared by the pages and the server (`platform/households.ts`), so nothing
// here imports the engine.
//
// Fields (PT, as the other forms): `nome`, the Casa's name; `pessoas` (checkboxes, the new Casa's members besides the
// Dono), `pessoa` (the one to put in or take out) and `servico` (checkboxes, the TMDB ids of the Casa's Serviços,
// #494).

export const HOUSEHOLDS_PATH = '/casas'
export const NEW_HOUSEHOLD_PATH = `${HOUSEHOLDS_PATH}/nova`
export const NEW_HOUSEHOLD_POST = `${NEW_HOUSEHOLD_PATH}/enviar`

/** A Casa's page. */
export const householdPath = (slug: string) =>
  `${HOUSEHOLDS_PATH}/${encodeURIComponent(slug)}`

/** Where a Casa page's forms post. */
export const householdActionPath = (slug: string) =>
  `${householdPath(slug)}/acao`

/** Where the Progresso da Casa's forms post (#526): "Vimos", the marking
 * sheet and the undo. */
export const householdShowsPath = (slug: string) =>
  `${householdPath(slug)}/series`

/** Where the Casa's Continuar assistindo is on its page (#526): a marking
 * comes back there. */
export const HOUSEHOLD_SHOWS_ANCHOR = 'continuar-assistindo'

/** The new Casa as the form says it, with the engine's names. */
export type NewHouseholdForm = { name: string; members: string[] }

/** What a Casa page asks, by its `acao`. */
export type HouseholdAction =
  | { kind: 'rename'; name: string }
  | { kind: 'add'; person: string }
  | { kind: 'remove'; person: string }
  | { kind: 'delete' }
  | { kind: 'services'; services: number[] }
  | {
      kind: 'debrid'
      service: DebridService
      key: string
    }
  /** The Casa's services, in the order to use them (#3447). */
  | { kind: 'debrid-order'; services: DebridService[] }
  /** None named: the first, for an app of before several keys. */
  | { kind: 'debrid-remove'; service?: DebridService }
  /** Asks an admin for the Chave do Finder (#4022). */
  | { kind: 'debrid-request' }
  | { kind: 'deepl'; key: string }
  | { kind: 'deepl-remove' }
  | { kind: 'opensubtitles'; username: string; password: string }
  | { kind: 'opensubtitles-remove' }

const ACTIONS = [
  'renomear',
  'por',
  'tirar',
  'excluir',
  'servicos',
  'debrid',
  'debrid-ordem',
  'debrid-remover',
  'debrid-pedir',
  'deepl',
  'deepl-remover',
  'opensubtitles',
  'opensubtitles-remover',
] as const

/** What a Casa page says after a form went through. */
const HOUSEHOLD_NOTICES = [
  'tv',
  'celular',
  'desconectada',
  'limpos',
  'administracao',
  'acesso',
  'criada',
  'renomeada',
  'posta',
  'tirada',
  'servicos',
  'debrid',
  'debrid-ordem',
  'debrid-removido',
  'debrid-pedido',
  'deepl',
  'deepl-removido',
  'opensubtitles',
  'opensubtitles-removido',
] as const
export type HouseholdNotice = (typeof HOUSEHOLD_NOTICES)[number]
const isHouseholdNotice = within(HOUSEHOLD_NOTICES)

/** Why a form was refused, in `?erro=`. */
const HOUSEHOLD_REFUSALS = [
  // No name.
  'nome',
  // A name over 60 letters.
  'nome-longo',
  // The Pessoa to put in or take out is not in filmes-dados.
  'pessoa',
  // "Pôr na Casa" with no one picked (#938).
  'quem',
  // Taking out someone who is not in the Casa.
  'fora',
  // Taking out the Casa's last Dono.
  'ultimo-dono',
  // A Serviço that is not on TMDB's list of Brazil (#494).
  'servico',
  // A new Serviço while TMDB's list cannot be read.
  'servicos-fora',
  // Debrid credential form validation.
  'chave-debrid',
  // A DeepL key that is empty, has a space or is too long (#1944).
  'chave-deepl',
  'acesso',
  // The OpenSubtitles login (#1956): a field left empty, the login
  // OpenSubtitles refused, and OpenSubtitles not answering.
  'login-opensubtitles',
  'opensubtitles-recusado',
  'opensubtitles-fora',
  // A debrid key its service refused, or the service not answering (#2134).
  'debrid-recusado',
  'debrid-fora',
  // The DeepL key the Free API refused, and DeepL not answering (#2133).
  'deepl-recusado',
  'deepl-fora',
  // Asking for the Chave do Finder with a key already there (#4022).
  'chave-dispensada',
  // A form with no action the page has.
  'acao',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix.
  'falha',
] as const
export type HouseholdRefusal = (typeof HOUSEHOLD_REFUSALS)[number]
export const isHouseholdRefusal = within(HOUSEHOLD_REFUSALS)

/** What `/casas` says after a Casa was deleted, or when the Casa a form
 * was about is gone (another Dono deleted it, or took her out of it). */
export const isHouseholdsNotice = (value: unknown): value is 'excluida' =>
  value === 'excluida'
export const isHouseholdsRefusal = (value: unknown): value is 'casa' =>
  value === 'casa'

/** The new Casa, or why not. */
export function parseNewHousehold(
  form: HouseholdCreateInput,
): NewHouseholdForm | HouseholdRefusal {
  const name = form.name?.trim() || undefined
  if (name === undefined) return 'nome'
  return {
    name,
    members: [
      ...new Set(form.members.map((value) => value.trim()).filter(Boolean)),
    ],
  }
}

/** The OpenSubtitles login the form links (#1956), or why not. */
function openSubtitlesLogin(form: HouseholdActionInput) {
  const username = form.username?.trim() ?? ''
  const password = form.password ?? ''
  const fits = (value: string) => value.length > 0 && value.length <= 256
  return fits(username) && fits(password)
    ? ({ kind: 'opensubtitles', username, password } as const)
    : ('login-opensubtitles' as const)
}

const debridService = (value: string | undefined): DebridService | undefined =>
  oneOf(
    ['real-debrid', 'torbox', 'alldebrid', 'premiumize'] as const,
    value?.trim() || undefined,
  )

/** The key of one of the Casa's debrid services (#1812), up to 8192 letters. */
function debridKey(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const service = debridService(form.debridService[0])
  const key = form.key ?? ''
  if (service === undefined) return 'servico'
  return key.length > 0 && key.length <= 8192
    ? { kind: 'debrid', service, key }
    : 'chave-debrid'
}

/** The Casa's debrid services, in the order the form lists them (#3447). */
function debridOrder(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const services = form.debridService.map(debridService)
  return services.length > 0 && services.every((s) => s !== undefined)
    ? { kind: 'debrid-order', services }
    : 'acao'
}

/** The debrid key to take out: the one the form names, if it names one. */
function debridRemoval(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const [named] = form.debridService
  if (named === undefined) return { kind: 'debrid-remove' }
  const service = debridService(named)
  return service ? { kind: 'debrid-remove', service } : 'acao'
}

/** A Casa's DeepL key (#1944): one word, up to 200 letters. */
function deeplKey(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const key = form.key?.trim() ?? ''
  return key.length > 0 && key.length <= 200 && !/\s/.test(key)
    ? { kind: 'deepl', key }
    : 'chave-deepl'
}

/** The actions read by a parser of their own. */
const OWN_PARSERS: Partial<
  Record<
    (typeof ACTIONS)[number],
    (form: HouseholdActionInput) => HouseholdAction | HouseholdRefusal
  >
> = {
  debrid: debridKey,
  'debrid-ordem': debridOrder,
  'debrid-remover': debridRemoval,
  'debrid-pedir': () => ({ kind: 'debrid-request' }),
  'deepl-remover': () => ({ kind: 'deepl-remove' }),
  deepl: deeplKey,
  'opensubtitles-remover': () => ({ kind: 'opensubtitles-remove' }),
  opensubtitles: openSubtitlesLogin,
}

/** The action of a Casa page's form, or why not. */
export function parseHouseholdAction(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const action = oneOf(ACTIONS, form.action?.trim() || undefined)
  if (action === 'excluir') return { kind: 'delete' }
  if (action === 'renomear') {
    const name = form.name?.trim() || undefined
    return name === undefined ? 'nome' : { kind: 'rename', name }
  }
  if (action === 'servicos') {
    const ids = [
      ...new Set(form.services.map((value) => value.trim()).filter(Boolean)),
    ].map(Number)
    return ids.every((id) => Number.isSafeInteger(id) && id > 0)
      ? { kind: 'services', services: ids }
      : 'servico'
  }
  const own = action && OWN_PARSERS[action]
  if (own) return own(form)
  if (action === undefined) return 'acao'
  const person = form.person?.trim() || undefined
  if (person === undefined) return action === 'por' ? 'quem' : 'pessoa'
  return { kind: action === 'por' ? 'add' : 'remove', person }
}

/** The query a Casa page keeps: a notice or a refusal it knows, and its
 * Ajustes técnicos (#2988), or one service or device of them (#3204). The
 * screen opens the list for one it does not know, so nothing is checked in
 * the entry's JavaScript. */
export const householdSearch = (search: Record<string, unknown>) => ({
  feito: isHouseholdNotice(search.feito) ? search.feito : undefined,
  erro: isHouseholdRefusal(search.erro) ? search.erro : undefined,
  ajustes: typeof search.ajustes === 'string' ? search.ajustes : undefined,
})

// The Lista da Casa's forms (#502) and what they hear back. A Dono posts to `POST /casas/<slug>/lista` from the
// Casa's page or a Cartaz card; a Presente posts to `POST /participar/lista` from the Link da Sessão's film sheet.
// Each form says `acao` (`por` or `tirar`) and `filme`, and the Dono's may say `volta`, the page of this site to go
// back to (the Cartaz). Shared by the pages and the server, so nothing here imports the engine.

/** Where a Dono's forms post. */
export const householdListPath = (slug: string) =>
  `${householdPath(slug)}/lista`

/** Where a Presente's form posts, from the Link da Sessão. */
export const LINK_LIST_PATH = '/participar/lista'

/** What the form asks. */
export type HouseholdListForm = {
  readonly add: boolean
  readonly film: string
  /** A page of this site to go back to; absent, the Casa's page. */
  readonly back?: string
}

/** A path of this site, never another site's (`//x`, `/\x`). */
const isLocalPath = (path: string | undefined): path is string =>
  path !== undefined && /^\/(?![/\\])/.test(path)

/** The form, or null when it is not one. */
export function parseHouseholdListForm(
  form: HouseholdListInput,
): HouseholdListForm | null {
  const action = oneOf(
    ['por', 'tirar'] as const,
    form.action?.trim() || undefined,
  )
  const film = form.film?.trim() || undefined
  if (action === undefined || film === undefined || !/^tt\d+$/.test(film))
    return null
  const back = form.back?.trim() || undefined
  return {
    add: action === 'por',
    film,
    ...(isLocalPath(back) && { back }),
  }
}

/** A Dono's "Pôr na lista" with no film picked from the search (#938). */
export const noFilmPicked = (form: HouseholdListInput) =>
  form.action?.trim() === 'por' && !form.film?.trim()

/** What the Casa's page says after a list form (`?lista=`); `filme` is a
 * "Pôr na lista" with no film picked. */
const LIST_NOTICES = ['posto', 'tirado', 'falha', 'filme'] as const
export type HouseholdListNotice = (typeof LIST_NOTICES)[number]

export const MY_LISTS = '/listas'

/** Her editor of the Lista. */
export const listEditorPath = (id: string) =>
  `${MY_LISTS}/${encodeURIComponent(id)}`

/** The Lista as anyone sees it, under her Perfil. */
export const publicListPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/lista/${encodeURIComponent(id)}`

/** What a post did, in `?feito=`. */
const LIST_DONE = ['criada', 'salva', 'copiada', 'excluida'] as const
export type ListDone = (typeof LIST_DONE)[number]

/** Why a post was refused, in `?erro=`. */
const LIST_REFUSALS = [
  'titulo',
  'longo',
  'muitos',
  'filme',
  'falha',
  'indisponivel',
] as const
export type ListRefusal = (typeof LIST_REFUSALS)[number]

export const listDone = (value: unknown): ListDone | undefined =>
  within(LIST_DONE)(value) ? value : undefined

export const listRefusal = (value: unknown): ListRefusal | undefined =>
  within(LIST_REFUSALS)(value) ? value : undefined

/** A film on the editor: what it posts and what it shows. */
export type EditorItem = {
  readonly secondTitle?: string
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly note: string
}

/** The films with the one at `index` moved `by` places (-1 up, 1 down);
 * the same films past either end. */
export function reorderFilms<T>(
  items: readonly T[],
  index: number,
  by: -1 | 1,
) {
  const to = index + by
  if (index < 0 || index >= items.length || to < 0 || to >= items.length)
    return [...items]
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item!)
  return next
}

/** The films with the one at `from` dropped at `to` (a drag). */
export function dropped<T>(items: readonly T[], from: number, to: number) {
  if (from === to || from < 0 || from >= items.length) return [...items]
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item!)
  return next
}

// A Casa's Coleção (#656): the films it has on disc or as a file, which Só o que temos lets through. The Casa page's
// Coleção forms post to `POST /casas/<slug>/colecao` with `acao` (`por`: `filme`, a tconst the Catálogo search fills,
// and `formato`, `disco` or `arquivo`; `tirar`: `filme`), and go back to the Casa page with `?colecao=posto|tirado`
// or `?colecao-erro=` with why not, at `#colecao`. Shared by the page and the server, so nothing here imports the
// engine.

/** Where the Coleção forms post. */
export const householdCollectionPath = (slug: string) =>
  `${householdPath(slug)}/colecao`

/** How a Casa has a film, as the form says it, and the engine's word. */
const COLLECTION_FORMATS = {
  disco: 'disc',
  arquivo: 'file',
} as const
type CollectionFormField = keyof typeof COLLECTION_FORMATS

/** What a Coleção form asks, with the engine's names. */
export type CollectionAction =
  | { kind: 'add'; film: string; format: 'disc' | 'file' }
  | { kind: 'remove'; film: string }

const NOTICES = ['posto', 'tirado'] as const
export type CollectionNotice = (typeof NOTICES)[number]

const REFUSALS = [
  // No film picked, or not a tconst.
  'filme',
  // A film the Catálogo does not have.
  'catalogo',
  // Neither disco nor arquivo.
  'formato',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix.
  'falha',
] as const
export type CollectionRefusal = (typeof REFUSALS)[number]

/** The action of a Coleção form, or why not. */
export function parseCollectionAction(
  form: HouseholdCollectionInput,
): CollectionAction | CollectionRefusal {
  const film = form.film?.trim() || undefined
  if (film === undefined || !/^tt\d+$/.test(film)) return 'filme'
  if (form.action?.trim() === 'tirar') return { kind: 'remove', film }
  const format = oneOf(
    Object.keys(COLLECTION_FORMATS) as CollectionFormField[],
    form.format?.trim() || undefined,
  )
  if (format === undefined) return 'formato'
  return { kind: 'add', film, format: COLLECTION_FORMATS[format] }
}

const isNotice = within(NOTICES)
const isRefusal = within(REFUSALS)

/** The query the Casa page keeps for its Coleção. */
export const householdCollectionSearch = (search: Record<string, unknown>) => ({
  colecao: isNotice(search.colecao) ? search.colecao : undefined,
  'colecao-erro': isRefusal(search['colecao-erro'])
    ? search['colecao-erro']
    : undefined,
})

// A Casa's Padrões (#489): the Climas and Restrições a Session started from the Casa takes, the same fields as a
// Programa (`config/presets.toml`). The Casa page's "Padrões" form posts to `POST /casas/<slug>/padroes`, with the
// field names of Nova Sessão (`climas`, `sem-climas`, `crianca`, `duracao`, `desde`, `ate`, `idioma`, `sem-ja-visto`,
// `sem-lento`, `sem-tristeza`, `so-o-que-temos`, #500, and the Painel's `painel-<slider>` next to its default, #505),
// and goes back to the Casa page with `?padroes=salvos` or `?padroes-erro=`. Shared by the page and the server, so
// nothing here imports the engine.

/** Where the Padrões form posts. */
export const householdDefaultsPath = (slug: string) =>
  `${householdPath(slug)}/padroes`

/** A Casa's defaults, with the engine's names (`PresetFields`). */
export type HouseholdDefaults = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
} & Pick<
  SessionRequestEditForm,
  | 'child'
  | 'maxDuration'
  | 'since'
  | 'until'
  | 'language'
  | 'unseen'
  | 'noSlow'
  | 'noSad'
  | 'panel'
> & {
    /** Só o que temos (#500), with the Casa's services: `{}`. */
    readonly onlyOurs?: { readonly services?: readonly number[] }
    /** A Casa's child has an age: off is a night's, never a default
     * (#1116). */
    readonly child?: number
  }

/** Why the form was refused, in `?padroes-erro=`: a field Nova Sessão
 * refuses the same way, the Clima or Restrição the engine refused
 * (`pedido`), or the engine's failure. */
export type HouseholdDefaultsRefusal = Extract<
  SessionRequestRefusal,
  'duracao' | 'anos' | 'crianca' | 'pedido' | 'indisponivel' | 'falha'
>

const HOUSEHOLD_DEFAULTS_REFUSALS: ReadonlyArray<HouseholdDefaultsRefusal> = [
  'duracao',
  'anos',
  'crianca',
  'pedido',
  'indisponivel',
  'falha',
]

export const isHouseholdDefaultsRefusal = (
  value: unknown,
): value is HouseholdDefaultsRefusal =>
  HOUSEHOLD_DEFAULTS_REFUSALS.includes(value as HouseholdDefaultsRefusal)

/** The query the Casa page keeps for the Padrões. */
export const householdDefaultsSearch = (search: Record<string, unknown>) => ({
  padroes: search.padroes === 'salvos' ? ('salvos' as const) : undefined,
  'padroes-erro': isHouseholdDefaultsRefusal(search['padroes-erro'])
    ? search['padroes-erro']
    : undefined,
})

// What the Sessões' and the Casa's pages read of their addresses.

/** The address's `surpresa`: `sim` for the first draw, or the films drawn
 * so far, comma-separated. Undefined for anything else. */
export function surpriseParam(value: unknown): string[] | undefined {
  if (value === 'sim') return []
  if (typeof value !== 'string' || value.length > 2000) return undefined
  const films = value.split(',')
  return films.every((film) => /^tt\d+$/u.test(film)) ? films : undefined
}

/** The words of `?filtro=`, each a list filter the Cartaz's acrescentar
 * read (#1221): short and few. */
export const filterWords = (value: unknown): string[] | undefined => {
  const all = (Array.isArray(value) ? value : [value]).filter(
    (word): word is string =>
      typeof word === 'string' && word.trim() !== '' && word.length <= 200,
  )
  return all.length > 0 ? all.slice(0, 10) : undefined
}

/** What the Casa's page keeps of its query for the list: the notice
 * (`?lista=`). */
export const householdListSearch = (search: Record<string, unknown>) => ({
  lista: within(LIST_NOTICES)(search.lista) ? search.lista : undefined,
})
