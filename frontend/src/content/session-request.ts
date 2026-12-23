import type { FeedbackActionCommand, RequestCommand } from './session-mutations'
import { within, oneOf } from './form-fields'
import { sessionPath } from './paths'
import {
  PROGRAM_SAVE_REFUSALS,
  ORIGIN_GROUPS,
  SESSION_PARAMS,
  fieldsOf,
  listFieldsOf,
  listFiltersOf,
  listStateOf,
  listStateOfFilters,
  type ListState,
} from './gallery-search'
import type { MutationFields } from '#/content/form-fields'
import type {
  ListFilterField,
  ListFilters,
  BrowseCountRequest,
  ListFilter,
  HouseholdJson,
} from '@filmes/engine'
import { mergeReadFields } from '@filmes/engine/merge-fields'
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
  // No film chosen, or "outro filme" with nothing typed.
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
 * text. Typing in the search is choosing "outro filme", even with no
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

// What the "Nova Sessão" form posts (`POST /sessoes/nova/enviar`, with `ler=sim` for "Ler") and what the pages hear
// back in their query: `/sessoes/<id>?feito=aberta`, `/sessoes/nova?nota=<the form "Ler" filled>` or
// `/sessoes/nova?erro=<refusal>`. Shared by the page and the server (`platform/sessions.ts`), so nothing here imports
// the engine.
//
// Fields (PT, as the other forms): `presentes` (repeated, slugs), `regra`
// (`padrao` | `media` | `de`) and `de` (a slug), `climas` (repeated),
// `quantos`, `pedido` (the Dono's words), and the Restrições: `duracao`
// and `duracao-min` (minutes, #540), `desde`/`ate` (years), `idioma`, `crianca` (age, 0 = no age),
// `gatilhos` and `parecido` (lists separated by commas), `sem-ja-visto`,
// `sem-lento`, `sem-violencia` (#539), `sem-tristeza`, `so-das-listas`
// (checkboxes, #504), `sem-climas` (repeated, the Climas turned away, #272,
// #346; a value may be a comma list), `com` (the people of the Com fulano,
// Wikidata QIDs by comma, #650), `serie` (`anterior` | `todos` |
// `tanto-faz`, the Série na ordem, #165), and `casa` (the slug of the Casa
// the form was filled from, #489; its chip posts `usar-casa`), and Só o que
// temos (#500): `so-o-que-temos` (checkbox) with `servico` (repeated, TMDB
// provider ids); with no `servico`, the Casa's. `continuar` (a Session's
// id) is "Continuar nela" (#548): the form goes to that Session's edit
// instead of opening another. On a new Session only, `tipo` (`filme` |
// `serie`, films or Séries de TV, #512). The Painel (#493): one `painel-<slider>` per
// slider, its step from 1 to 5, next to `painel-<slider>-padrao`, its
// default step, which the request leaves out. The tag picker (#588): `tags`
// (repeated, every chip, which pulls) and `so-tags` (repeated, the chips set
// to "só", which keep only their films).
//
// The filter sheet (#989) posts each list filter as two repeated fields, include and exclude (`SESSION_PARAMS`): the
// Clima's are `so-climas` and `sem-climas` (Só de and Nada de), the tag's `so-tags` and `sem-tags`, the person's
// `com` and `sem-com`, and the rest (`genero`, `decada`, `streaming`, `pais`, `idioma-original`, `premio`,
// `curadoria`, `saga`, `compositor`, `estudio`, each with its `sem-`) are the Restrição `list_filters` (`filters`,
// #988). A value both included and excluded is excluded. With them, the Galeria's filters of Pedir filme's steps
// (#1531): `oferta` (repeated: `assinatura`, `gratis`, `aluguel`, `compra`, with a `streaming`), `maior-nota=sim` and
// `classificacao` (L to 16).

type Filters = Record<string, string[]>

type RequestInput = RequestCommand['data']

/** The UI still reads the live form. Server commands already have named values. */
function requestFields(input: MutationFields | RequestInput): RequestInput {
  if (!(input instanceof FormData || input instanceof URLSearchParams))
    return input
  return requestFromFilters(fieldsOf(input))
}

/** Device requests use the same form fields as Pedir filme. Identity and the
 * household come from the authenticated client, never from a guide field. */
export function deviceRequestFields({
  attendees,
  request,
  guide = {},
}: Record<string, unknown>) {
  if (
    !Array.isArray(attendees) ||
    !attendees.length ||
    attendees.length > 20 ||
    !attendees.every(
      (value: unknown): value is string =>
        typeof value === 'string' && value.length > 0 && value.length <= 64,
    ) ||
    (request !== undefined &&
      (typeof request !== 'string' || request.length > 400)) ||
    !guide ||
    typeof guide !== 'object' ||
    Array.isArray(guide)
  )
    return null
  const filters: Filters = {}
  for (const [key, values] of Object.entries(guide)) {
    if (
      !/^[a-z][a-z0-9_-]{0,60}$/u.test(key) ||
      ['constructor', 'casa', 'presentes', 'pedido'].includes(key) ||
      !Array.isArray(values) ||
      !values.every(
        (v: unknown): v is string => typeof v === 'string' && v.length <= 400,
      )
    )
      return null
    filters[key] = values
  }
  filters.presentes = attendees
  if (request) filters.pedido = [request.trim()]
  return requestFromFilters(filters)
}

function requestFromFilters(filters: Filters): RequestInput {
  return {
    request: filters.pedido?.[0],
    rule: filters.regra?.[0],
    household: filters.casa?.[0],
    attendees: filters.presentes ?? [],
    moods: filters.climas ?? [],
    filters,
  }
}

const unique = (values: string[]) => [
  ...new Set(values.map((value) => value.trim()).filter(Boolean)),
]
const field = (form: Filters, name: string) =>
  form[name]?.[0]?.trim() || undefined
const all = (form: Filters, name: string) => unique(form[name] ?? [])

/** The sentence "Ler" read (#1071), next to `pedido`: Recomendar reads
 * `pedido` itself when the two differ. */
export const READ_SENTENCE = 'pedido-lido'

/** The Regras the form offers, by their value in the form. */
export const RULE_CHOICES = {
  padrao: 'default',
  media: 'average',
  de: 'by',
} as const
type RuleChoice = keyof typeof RULE_CHOICES
const ruleChoices = Object.keys(RULE_CHOICES) as RuleChoice[]

/** The Série na ordem's modes the form offers, by their value in the form
 * (the engine's `SERIES_ORDER_MODES`); `anterior` is the engine's default. */
export const SERIES_ORDER_CHOICES = {
  anterior: 'previous',
  todos: 'all',
  'tanto-faz': 'off',
} as const
type SeriesOrderChoice = keyof typeof SERIES_ORDER_CHOICES
export const DEFAULT_SERIES_ORDER_CHOICE: SeriesOrderChoice = 'anterior'
const seriesOrderChoices = Object.keys(
  SERIES_ORDER_CHOICES,
) as SeriesOrderChoice[]

/** What the Session recommends, by its value in the form (#512): films
 * or Séries de TV, never both. `filme` is the default. */
export const KIND_CHOICES = { filme: 'film', serie: 'show' } as const
export type KindChoice = keyof typeof KIND_CHOICES
export const DEFAULT_KIND_CHOICE: KindChoice = 'filme'

/** The oldest child the Restrição takes (the engine's `MAX_CHILD_AGE`). */
export const MAX_CHILD_AGE = 17

/** The Session the form asks for, with the engine's field names
 * (`RecommendSessionRequest`). */
export type SessionRequestForm = {
  attendees: string[]
  rule: (typeof RULE_CHOICES)[RuleChoice]
  by?: string
  moods: string[]
  count?: number
  request?: string
  maxDuration?: number
  minDuration?: number
  since?: number
  until?: number
  language?: string
  /** `false`: no age limit tonight, though a child is a Presente (#1116). */
  child?: number | false
  triggers?: string[]
  similar?: string[]
  withPeople?: string[]
  unseen?: boolean
  noSlow?: boolean
  noViolence?: boolean
  noSad?: boolean
  noMoods?: string[]
  onlyMoods?: string[]
  minRating?: number
  minVotes?: number
  watchlistOnly?: boolean
  /** Só o que temos (#500): the services asked, or none for the Casa's. */
  onlyOurs?: { services?: number[] }
  seriesOrder?: (typeof SERIES_ORDER_CHOICES)[SeriesOrderChoice]
  /** Only for Séries de TV: films need no field. */
  kind?: 'show'
  /** The Painel's steps off the default, by slider (the engine's
   * `Panel`). */
  panel?: Readonly<Record<string, number>>
  /** The tag picker's chips (#588): every one pulls, by its English name. */
  tags?: string[]
  /** The chips set to "só": only their films stay. */
  onlyTags?: string[]
  /** The Casa the form was filled from (#489), by slug. */
  household?: string
  /** The filter sheet's list filters (#989): the Restrição `list_filters`
   * (#988). */
  filters?: ListFilters
}

class Refused extends Error {
  constructor(readonly refusal: SessionRequestRefusal) {
    super(refusal)
  }
}

/** A whole number in [min, max] or absent; anything else is `refusal`. */
function integer(
  form: Filters,
  name: string,
  [min, max]: readonly [number, number],
  refusal: SessionRequestRefusal,
): number | undefined {
  const text = field(form, name)
  if (text === undefined) return undefined
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN
  if (!(value >= min && value <= max)) throw new Refused(refusal)
  return value
}

/** The items of a list field, separated by commas, each trimmed, the empty
 * ones left out; undefined when none. */
function list(form: Filters, name: string): string[] | undefined {
  const items = (field(form, name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
  return items.length > 0 ? items : undefined
}

/** The filter sheet's state of the form (#989). */
const sheetOf = (form: Filters): ListState => listStateOf(form, SESSION_PARAMS)

/** The values of a group on one side of the sheet; undefined when none. */
const sideOf = (
  state: ListState,
  group: ListFilterField,
  side: 'include' | 'exclude',
): string[] | undefined => {
  const values = Object.entries(state[group] ?? {})
    .filter(([, on]) => on === side)
    .map(([value]) => value)
  return values.length > 0 ? values : undefined
}

/** The groups that are the Restrição `list_filters` as they are. */
const FILTER_GROUPS = [
  'genres',
  'decades',
  'services',
  ...ORIGIN_GROUPS,
] as const satisfies ReadonlyArray<ListFilterField>

/** The offers Onde assistir counts a service by (#1531), as the
 * Galeria's `oferta` names them. */
export const SESSION_OFFERS = {
  assinatura: 'subscription',
  gratis: 'free',
  aluguel: 'rent',
  compra: 'buy',
} as const satisfies Record<
  string,
  NonNullable<ListFilters['offerTypes']>[number]
>

export type SessionOffer = keyof typeof SESSION_OFFERS

/** What counts with no offer chosen: as the Galeria's default. */
export const DEFAULT_SESSION_OFFERS: readonly SessionOffer[] = [
  'assinatura',
  'gratis',
]

/** The badges of "Classificação indicativa" (#1531), as the Galeria's
 * "Classificação até". */
export const SESSION_AGE_RATINGS = ['L', '10', '12', '14', '16'] as const

/** The Galeria's filters Pedir filme asks with the list filters (#1531):
 * the offers (`oferta`, repeated; only with a service, and not the
 * default ones), "Os 250 de maior nota" (`maior-nota=sim`) and the
 * "Classificação indicativa" (`classificacao`). */
function galleryFiltersOf(
  form: Filters,
  state: ListState,
): Pick<ListFilters, 'offerTypes' | 'topRated' | 'maxAgeRating'> {
  const asked = new Set(form.oferta ?? [])
  const offers = (Object.keys(SESSION_OFFERS) as SessionOffer[]).filter(
    (offer) => asked.has(offer),
  )
  const service = Object.keys(state.services ?? {}).length > 0
  const plain =
    offers.length === 0 || offers.join() === DEFAULT_SESSION_OFFERS.join()
  const rating = SESSION_AGE_RATINGS.find(
    (badge) => badge === field(form, 'classificacao'),
  )
  return {
    ...(service &&
      !plain && { offerTypes: offers.map((offer) => SESSION_OFFERS[offer]) }),
    ...(field(form, 'maior-nota') === 'sim' && { topRated: true }),
    ...(rating !== undefined && { maxAgeRating: rating }),
  }
}

/** The sheet's list filters that are no other Restrição: the groups of
 * `FILTER_GROUPS`, the tags and people turned away (the ones kept are
 * Só de a tag and Com fulano), and the Galeria's filters of the steps. */
function filtersOf(state: ListState, form: Filters): ListFilters | undefined {
  const lists = listFiltersOf(state, FILTER_GROUPS)
  const tags = sideOf(state, 'tags', 'exclude')
  const people = sideOf(state, 'people', 'exclude')
  const exclude = {
    ...lists?.exclude,
    ...(tags && { tags }),
    ...(people && { people }),
  }
  const filters = {
    ...(lists?.include && { include: lists.include }),
    ...(Object.keys(exclude).length > 0 && { exclude }),
    ...galleryFiltersOf(form, state),
  }
  return Object.keys(filters).length > 0 ? filters : undefined
}

/** The Climas asked for: the "Só de" ones pull the order too (#444). */
const moodsOf = (form: Filters, moods: string[]): string[] => [
  ...new Set([
    ...unique(moods),
    ...(sideOf(sheetOf(form), 'moods', 'include') ?? []),
  ]),
]

/** The tag chips (#588): the "só" ones pull too, as `onlyTags` asks the
 * same tag in `tags`. */
const tagsOf = (form: Filters) => {
  const only = sideOf(sheetOf(form), 'tags', 'include')
  const tags = [...new Set([...all(form, 'tags'), ...(only ?? [])])]
  return { tags: tags.length > 0 ? tags : undefined, onlyTags: only }
}

const checked = (form: Filters, name: string) =>
  form[name]?.[0] === 'sim' || undefined

/** The form field that says the "Só filmes que ninguém viu" chip was on
 * the form, so an unchecked chip is a "no" (#996). */
export const UNSEEN_SHOWN = 'sem-ja-visto-campo'

/** "Só filmes que ninguém viu", on by default in a Sessão (#996): `false`
 * when the form showed the chip and it went unchecked; otherwise nothing,
 * and the engine's default holds (a form without the chip that sends it,
 * as an old one, asks for it on). */
const unseenOf = (form: Filters): boolean | undefined =>
  Object.hasOwn(form, UNSEEN_SHOWN)
    ? form['sem-ja-visto']?.[0] === 'sim'
      ? undefined
      : false
    : checked(form, 'sem-ja-visto')

/** The marker the "por causa de" box sends when the form shows it
 * (#1116): its box unchecked is then the child Restrição off tonight. */
export const PRESENT_CHILD_SHOWN = 'crianca-presente-mostrada'
/** The box itself, its value the youngest child's age. */
export const PRESENT_CHILD = 'crianca-presente'

/** The child's age the form asks (#1116): the one picked (the Programa's
 * chips, the Restrições in "Ajustar"), else the "por causa de" box's, or `false` with the
 * box shown and unchecked; nothing when the form says nothing, and the
 * engine takes a child Presente's age itself. */
const childOf = (form: Filters): number | false | undefined => {
  const picked = integer(form, 'crianca', [0, MAX_CHILD_AGE], 'crianca')
  if (picked !== undefined) return picked
  if (!Object.hasOwn(form, PRESENT_CHILD_SHOWN)) return undefined
  return integer(form, PRESENT_CHILD, [0, MAX_CHILD_AGE], 'crianca') ?? false
}

/** `childOf` for a form that comes back filled: the box's age is not
 * kept as a pick, so the box comes back checked and the pick in "Ajustar" empty. */
const childDraftOf = (form: Filters): number | false | undefined => {
  const picked = childOf(form)
  return picked === false || !Object.hasOwn(form, PRESENT_CHILD)
    ? picked
    : (integer(form, 'crianca', [0, MAX_CHILD_AGE], 'crianca') ?? undefined)
}

const IMDB_ID = /^tt\d+$/

/** Só o que temos (#500): the services marked, or none for the Casa's
 * (`{}`); nothing with the chip off. A value that is not an id is left
 * out. */
function onlyOursOf(form: Filters): SessionRequestForm['onlyOurs'] {
  if (!checked(form, 'so-o-que-temos')) return undefined
  const services = [
    ...new Set(
      all(form, 'servico')
        .filter((id) => /^[1-9]\d{0,8}$/.test(id))
        .map(Number),
    ),
  ]
  return services.length > 0 ? { services } : {}
}

/** Só o que temos asked with no service: a refusal unless a Casa gives
 * them (`household`). */
const missingServices = (
  asked: Pick<SessionRequestForm, 'onlyOurs' | 'household'>,
) =>
  asked.onlyOurs !== undefined && !asked.onlyOurs.services && !asked.household

function attendeesAndRule(data: RequestInput) {
  const form = data.filters
  const attendees = unique(data.attendees)
  if (attendees.length === 0) throw new Refused('presentes')
  const rule = RULE_CHOICES[oneOf(ruleChoices, data.rule?.trim()) ?? 'padrao']
  if (rule !== 'by') return { attendees, rule }
  const by = field(form, 'de')
  if (by === undefined || !attendees.includes(by)) throw new Refused('de')
  return { attendees, rule, by }
}

const YEARS = [1870, 2100] as const

/** The Nota mínima's choices (#648), the engine's steps above the floor:
 * 7 is the floor every film already has. */
export const MIN_RATINGS = [7.5, 8, 8.5, 9, 9.5] as const

/** The votes' range (#648), the engine's. */
const MIN_VOTES_RANGE = [1000, 1_000_000] as const

/** The floor, which a request of the chat may ask: it takes no film out,
 * and Editar o pedido keeps it. */
const RATING_FLOOR = 7

/** The Nota mínima chosen, one of `MIN_RATINGS` or the floor, or `nota`. */
function minRating(form: Filters): number | undefined {
  const text = field(form, 'nota-minima')
  if (text === undefined) return undefined
  const value = Number(text)
  if (value !== RATING_FLOOR && !MIN_RATINGS.some((rating) => rating === value))
    throw new Refused('nota')
  return value
}

function years(form: Filters) {
  const since = integer(form, 'desde', YEARS, 'anos')
  const until = integer(form, 'ate', YEARS, 'anos')
  if (since !== undefined && until !== undefined && since > until)
    throw new Refused('anos')
  return { since, until }
}

function similar(form: Filters) {
  const ids = list(form, 'parecido')
  if (ids?.some((id) => !IMDB_ID.test(id))) throw new Refused('parecido')
  return ids
}

const QID = /^Q\d+$/

/** The people of the Com fulano (#650): Wikidata ids, each once; one
 * also turned away on the sheet is not. */
function withPeople(form: Filters) {
  const ids = all(form, 'com').flatMap((value) =>
    value
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  )
  if (ids.some((id) => !QID.test(id))) throw new Refused('com')
  return sideOf(sheetOf(form), 'people', 'include')
}

/** The sheet's Restrições but Com fulano: Só de and Nada de a Clima, Só
 * de a tag, and the list filters. */
function sheetFields(form: Filters) {
  const state = sheetOf(form)
  return {
    noMoods: sideOf(state, 'moods', 'exclude'),
    onlyMoods: sideOf(state, 'moods', 'include'),
    filters: filtersOf(state, form),
  }
}

/** The Série na ordem asked for; nothing for the default mode, which the
 * engine applies by itself, or for a value the form does not offer. */
function seriesOrder(form: Filters) {
  const choice = oneOf(seriesOrderChoices, field(form, 'serie'))
  return choice === undefined || choice === DEFAULT_SERIES_ORDER_CHOICE
    ? undefined
    : SERIES_ORDER_CHOICES[choice]
}

/** `show` when the form asks for Séries de TV; nothing for films. */
const kindOf = (form: Filters) =>
  field(form, 'tipo') === 'serie' ? ('show' as const) : undefined

const PANEL = 'painel-'
const DEFAULT = '-padrao'

/** The field of a slider's step, and the one of its default step. */
export const panelField = (slider: string) => `${PANEL}${slider}`
export const panelDefaultField = (slider: string) =>
  `${PANEL}${slider}${DEFAULT}`

/** The Painel's steps off the default (#493); undefined when every
 * slider is at its default. A step outside 1 to 5 is `pedido`. */
function panelOf(form: Filters): Record<string, number> | undefined {
  const steps: Record<string, number> = {}
  for (const name of Object.keys(form)) {
    if (!name.startsWith(PANEL) || name.endsWith(DEFAULT)) continue
    const step = integer(form, name, [1, 5], 'pedido')
    if (step === undefined) continue
    if (field(form, `${name}${DEFAULT}`) === String(step)) continue
    steps[name.slice(PANEL.length)] = step
  }
  return Object.keys(steps).length > 0 ? steps : undefined
}

/** Whether the form has the Painel's sliders. */
const hasPanel = (form: Filters) =>
  Object.keys(form).some((name) => name.startsWith(PANEL))

/** Drops the absent fields, so the request holds only what was asked. */
const present = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T

/** The request and the Restrições: what the form asks besides who and
 * the Regra. */
function contextOf(data: RequestInput): SessionRequestEditForm {
  const form = data.filters
  return present({
    moods: moodsOf(form, data.moods),
    count: integer(form, 'quantos', [1, 50], 'quantos'),
    request: data.request?.trim() || undefined,
    maxDuration: integer(form, 'duracao', [1, 1000], 'duracao'),
    minDuration: integer(form, 'duracao-min', [1, 1000], 'duracao-min'),
    ...years(form),
    language: field(form, 'idioma'),
    child: childOf(form),
    triggers: list(form, 'gatilhos'),
    similar: similar(form),
    withPeople: withPeople(form),
    unseen: unseenOf(form),
    noSlow: checked(form, 'sem-lento'),
    noViolence: checked(form, 'sem-violencia'),
    noSad: checked(form, 'sem-tristeza'),
    ...sheetFields(form),
    minRating: minRating(form),
    minVotes: integer(form, 'votos-minimos', MIN_VOTES_RANGE, 'votos'),
    watchlistOnly: checked(form, 'so-das-listas'),
    onlyOurs: onlyOursOf(form),
    seriesOrder: seriesOrder(form),
    panel: panelOf(form),
    ...tagsOf(form),
  })
}
function read(data: RequestInput): SessionRequestForm {
  const form = data.filters
  const asked = present({
    ...attendeesAndRule(data),
    ...contextOf(data),
    kind: kindOf(form),
    household: data.household?.trim() || undefined,
  })
  if (missingServices(asked)) throw new Refused('servicos')
  return asked
}

/** The form as the engine's request, or why the page refuses it. The
 * engine still checks what it alone knows (the Pessoas, the Catálogo). */
export function parseSessionRequest(
  input: MutationFields | RequestInput,
): { ok: SessionRequestForm } | { refused: SessionRequestRefusal } {
  const data = requestFields(input)
  try {
    return { ok: read(data) }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.refusal }
    throw error
  }
}

/** The form's request and Restrições as they are, for the page to see
 * which Programa still holds (#1103); null while a field is refused (a
 * year half typed). */
export function readSessionContext(
  input: MutationFields | RequestInput,
): SessionRequestEditForm | null {
  const data = requestFields(input)
  try {
    return contextOf(data)
  } catch (error) {
    if (error instanceof Refused) return null
    throw error
  }
}

/** What the edit form of an open Session asks (#372): the request and the
 * Restrições, with no Presentes nor Regra (the engine's
 * `SessionRequestEdit`). */
export type SessionRequestEditForm = Omit<
  SessionRequestForm,
  'attendees' | 'rule' | 'by' | 'kind' | 'household'
> & {
  /** The new group (#548); the current Presentes when left out. */
  attendees?: string[]
}

/** The Presentes the edit form checks; none when it has no such field
 * (`presentes-campo`), and a refusal when it has one with nobody. */
function editAttendees(data: RequestInput): string[] | undefined {
  const form = data.filters
  const attendees = unique(data.attendees)
  if (attendees.length > 0) return attendees
  if (form['presentes-campo']?.[0] === 'sim') throw new Refused('presentes')
  return undefined
}

/** The edit form as the engine's edit, or why the page refuses it. */
export function parseSessionEdit(
  input: MutationFields | RequestInput,
): { ok: SessionRequestEditForm } | { refused: SessionRequestRefusal } {
  const data = requestFields(input)
  try {
    const asked = present({
      ...contextOf(data),
      attendees: editAttendees(data),
    })
    // The edit shows the Painel (#933): every slider back at its default
    // is a Painel too, which a redo would otherwise inherit.
    if (asked.panel === undefined && hasPanel(data.filters)) asked.panel = {}
    if (missingServices(asked)) return { refused: 'servicos' }
    return { ok: asked }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.refusal }
    throw error
  }
}

// The edit's request back in the form's fields (#2980), for the app: its screen starts with them, as the site's form
// starts with its controls.

type ListsAsked = Pick<
  Partial<SessionRequestForm>,
  'filters' | 'onlyMoods' | 'noMoods' | 'onlyTags' | 'withPeople'
>

/** The sheet's state of a request: its list filters, and the Restrições
 * the sheet stands for (Só de and Nada de a Clima, Só de a tag, Com
 * fulano). */
export function sessionListState(asked: ListsAsked): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {
    ...listStateOfFilters(asked.filters),
  }
  const put = (
    group: string,
    values: readonly string[] | undefined,
    side: 'include' | 'exclude',
  ) => {
    for (const value of values ?? []) {
      state[group] = { ...state[group], [value]: side }
    }
  }
  put('moods', asked.onlyMoods, 'include')
  put('tags', asked.onlyTags, 'include')
  put('people', asked.withPeople, 'include')
  // Excluded last: a value both ways is excluded, as the parser reads it.
  put('moods', asked.noMoods, 'exclude')
  return state
}

/** The list a Sessão gives with no size asked. */
export const DEFAULT_SIZE = 5

const keyOf = <K extends string, V>(choices: Record<K, V>, value: V) =>
  (Object.keys(choices) as K[]).find((key) => choices[key] === value)

/** The fields of `asked` that are one text each, none for the ones it
 * leaves out. */
function textFields(
  asked: SessionRequestEditForm,
): Record<string, string | number | false | undefined> {
  const yes = (on: boolean | undefined) => (on ? 'sim' : undefined)
  const { filters } = asked
  return {
    duracao: asked.maxDuration,
    'duracao-min': asked.minDuration,
    desde: asked.since,
    ate: asked.until,
    idioma: asked.language,
    crianca: asked.child,
    gatilhos: asked.triggers?.join(', '),
    'sem-lento': yes(asked.noSlow),
    'sem-violencia': yes(asked.noViolence),
    'sem-tristeza': yes(asked.noSad),
    'so-das-listas': yes(asked.watchlistOnly),
    // Shown and not marked: the films she saw may come too (#996).
    [UNSEEN_SHOWN]: yes(asked.unseen === false),
    'nota-minima': asked.minRating,
    'votos-minimos': asked.minVotes,
    quantos: asked.count === DEFAULT_SIZE ? undefined : asked.count,
    serie:
      asked.seriesOrder && keyOf(SERIES_ORDER_CHOICES, asked.seriesOrder),
    'maior-nota': yes(filters?.topRated),
    classificacao: filters?.maxAgeRating,
    ...Object.fromEntries(
      Object.entries(asked.panel ?? {}).map(([slider, step]) => [
        panelField(slider),
        step,
      ]),
    ),
  }
}

/** The request `asked` as the fields a device sends (`deviceRequestFields`). */
export function requestGuideOf(asked: SessionRequestEditForm): Filters {
  const fields: Filters = {}
  const put = (name: string, value: string | number) =>
    (fields[name] ??= []).push(String(value))
  for (const [name, value] of Object.entries(textFields(asked)))
    if (value !== undefined && value !== false && value !== '')
      put(name, value)
  for (const mood of asked.moods) put('climas', mood)
  for (const film of asked.similar ?? []) put('parecido', film)
  for (const service of asked.onlyOurs?.services ?? []) put('servico', service)
  for (const type of asked.filters?.offerTypes ?? []) {
    const offer = keyOf(SESSION_OFFERS, type)
    if (offer) put('oferta', offer)
  }
  const only = new Set(asked.onlyTags)
  for (const tag of asked.tags ?? []) if (!only.has(tag)) put('tags', tag)
  for (const [name, value] of listFieldsOf(
    sessionListState(asked),
    SESSION_PARAMS,
  ))
    put(name, value)
  return fields
}

/** A field's value, or undefined where the form would refuse it. */
function loose<A>(value: () => A): A | undefined {
  try {
    return value()
  } catch (error) {
    if (error instanceof Refused) return undefined
    throw error
  }
}

/** The form as the Dono left it, for "Ler" to fill on top: every field she
 * set, refusing nothing; a number that would be refused is left out, and
 * sending the form says why. */
/** The age a child Programa starts on (#1276): the one the Dono already
 * picked on its chips, else the "por causa de" box's (the youngest child
 * marked), else the Programa's own (`fallback`). One age, so the chips,
 * the box and the Cartaz agree. */
export function presetChildAge(
  input: MutationFields | RequestInput,
  fallback: number,
): number {
  const form = requestFields(input).filters
  const picked = loose(() =>
    integer(form, 'crianca', [0, MAX_CHILD_AGE], 'crianca'),
  )
  if (picked !== undefined) return picked
  const box = Object.hasOwn(form, PRESENT_CHILD_SHOWN)
    ? loose(() => integer(form, PRESENT_CHILD, [0, MAX_CHILD_AGE], 'crianca'))
    : undefined
  return box ?? fallback
}

export function draftOf(
  input: MutationFields | RequestInput,
): Partial<SessionRequestForm> {
  const data = requestFields(input)
  const form = data.filters
  return present({
    attendees: unique(data.attendees),
    rule: RULE_CHOICES[oneOf(ruleChoices, data.rule?.trim()) ?? 'padrao'],
    by: field(form, 'de'),
    moods: moodsOf(form, data.moods),
    count: loose(() => integer(form, 'quantos', [1, 50], 'quantos')),
    request: data.request?.trim() || undefined,
    maxDuration: loose(() => integer(form, 'duracao', [1, 1000], 'duracao')),
    minDuration: loose(() =>
      integer(form, 'duracao-min', [1, 1000], 'duracao-min'),
    ),
    since: loose(() => integer(form, 'desde', YEARS, 'anos')),
    until: loose(() => integer(form, 'ate', YEARS, 'anos')),
    language: field(form, 'idioma'),
    child: loose(() => childDraftOf(form)),
    triggers: list(form, 'gatilhos'),
    similar: list(form, 'parecido'),
    withPeople: loose(() => withPeople(form)),
    unseen: unseenOf(form),
    noSlow: checked(form, 'sem-lento'),
    noViolence: checked(form, 'sem-violencia'),
    noSad: checked(form, 'sem-tristeza'),
    ...sheetFields(form),
    minRating: loose(() => minRating(form)),
    minVotes: loose(() =>
      integer(form, 'votos-minimos', MIN_VOTES_RANGE, 'votos'),
    ),
    watchlistOnly: checked(form, 'so-das-listas'),
    onlyOurs: onlyOursOf(form),
    seriesOrder: seriesOrder(form),
    kind: kindOf(form),
    panel: loose(() => panelOf(form)),
    ...tagsOf(form),
    household: data.household?.trim() || undefined,
  })
}

/** The Restrições of a form, refusing what Nova Sessão refuses but Só o
 * que temos with no service: a Casa's Padrões (#500) take the Casa's. */
export function parseRestrictions(
  input: MutationFields | Filters,
): { ok: SessionRequestEditForm } | { refused: SessionRequestRefusal } {
  const data = requestFromFilters(
    input instanceof FormData || input instanceof URLSearchParams
      ? fieldsOf(input)
      : input,
  )
  try {
    return { ok: contextOf(data) }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.refusal }
    throw error
  }
}

// Pedir filme's live count (#1634, map #1503): the request as the form holds it, read as the Galeria's count of the
// Candidatos (`browseCount` with `candidates`), the duration too (#1639). What it cannot read: the services (asked
// film by film of the TMDB), the child's age, the tag Restrições, the lists and the Parecido are left out, and named,
// so the number never claims them.

/** What the count leaves out, in the order the line names them. */
const UNCOUNTED = ['services', 'child', 'themes', 'lists', 'similar'] as const

export type Uncounted = (typeof UNCOUNTED)[number]

/** What the count reads, by where Pedir filme asks it, in its order: the
 * warning of few films names the ones to loosen. */
const COUNTED_STEPS = [
  'clima',
  'parecido',
  'tempo',
  'limites',
  'genero',
  'origem',
  'tags',
] as const

type CountedStep = (typeof COUNTED_STEPS)[number]

/** The answer of `/sessoes/nova/contar`: how many pass (null when the
 * engine could not count), what the number leaves out and the steps set
 * that narrow it. */
export type RequestCount = {
  readonly total: number | null
  readonly uncounted: readonly Uncounted[]
  readonly narrowing: readonly CountedStep[]
}

type Form = Partial<SessionRequestForm>

const some = (values: readonly unknown[] | undefined) =>
  values !== undefined && values.length > 0

/** `base`'s values and `more`'s, once each; absent when none. */
const joined = <T>(base: readonly T[] | undefined, more: readonly T[] = []) => {
  const all = [...new Set([...(base ?? []), ...more])]
  return all.length > 0 ? all : undefined
}

/** The filter without its services, which the count cannot read. */
const withoutServices = (filter: ListFilter | undefined): ListFilter =>
  Object.fromEntries(
    Object.entries(filter ?? {}).filter(([field]) => field !== 'services'),
  ) as ListFilter

/** The include side the count reads: the list filters', with the "Só
 * esses climas", "Com fulano" and "só" tags of the request on top (a film
 * of either passes: the count is a bound, not the Recomendação). */
function includeOf(form: Form): ListFilter {
  const include = withoutServices(form.filters?.include)
  const moods = joined(include.moods, form.onlyMoods)
  const people = joined(include.people, form.withPeople)
  const tags = joined(include.tags, form.onlyTags)
  return {
    ...include,
    ...(moods && { moods }),
    ...(people && { people }),
    ...(tags && { tags }),
  }
}

/** What the form asks that the count leaves out. */
function uncountedOf(form: Form): Uncounted[] {
  const left: Record<Uncounted, boolean> = {
    services:
      form.onlyOurs !== undefined ||
      some(form.filters?.include?.services) ||
      some(form.filters?.exclude?.services),
    child: typeof form.child === 'number',
    themes:
      form.noSad === true ||
      form.noSlow === true ||
      form.noViolence === true ||
      some(form.noMoods) ||
      some(form.triggers),
    lists: form.watchlistOnly === true,
    similar: some(form.similar),
  }
  return UNCOUNTED.filter((part) => left[part])
}

const anyValue = (filter: ListFilter, fields: readonly (keyof ListFilter)[]) =>
  fields.some((field) => some(filter[field]))

/** The steps set that the count reads, for the warning to name. */
function narrowingOf(
  form: Form,
  include: ListFilter,
  exclude: ListFilter,
): CountedStep[] {
  const either = (fields: readonly (keyof ListFilter)[]) =>
    anyValue(include, fields) || anyValue(exclude, fields)
  const on: Record<CountedStep, boolean> = {
    clima: either(['moods']),
    parecido: either(['people']),
    tempo: form.maxDuration !== undefined || form.minDuration !== undefined,
    limites: form.minRating !== undefined || form.minVotes !== undefined,
    genero:
      either(['genres', 'decades']) ||
      form.since !== undefined ||
      form.until !== undefined,
    origem:
      either(ORIGIN_GROUPS) ||
      form.filters?.topRated === true ||
      form.filters?.maxAgeRating !== undefined,
    tags: either(['tags']),
  }
  return COUNTED_STEPS.filter((step) => on[step])
}

/** The count's request for the form `form`, what it leaves out and the
 * steps that narrow it. */
export function countRequestOf(form: Form): {
  request: BrowseCountRequest
  uncounted: Uncounted[]
  narrowing: CountedStep[]
} {
  const include = includeOf(form)
  const exclude = withoutServices(form.filters?.exclude)
  const request: BrowseCountRequest = {
    candidates: true,
    ...(form.kind === 'show' && { kind: 'show' as const }),
    ...(form.since !== undefined && { since: form.since }),
    ...(form.until !== undefined && { until: form.until }),
    ...(form.minDuration !== undefined && { minDuration: form.minDuration }),
    ...(form.maxDuration !== undefined && { maxDuration: form.maxDuration }),
    ...(form.minRating !== undefined && { minRating: form.minRating }),
    ...(form.minVotes !== undefined && { minVotes: form.minVotes }),
    ...(form.filters?.topRated === true && { topRated: true }),
    ...(form.filters?.maxAgeRating !== undefined && {
      maxAgeRating: form.filters.maxAgeRating,
    }),
    ...(Object.keys(include).length > 0 && { include }),
    ...(Object.keys(exclude).length > 0 && { exclude }),
  }
  return {
    request,
    uncounted: uncountedOf(form),
    narrowing: narrowingOf(form, include, exclude),
  }
}

// What a Casa's chip does to Nova Sessão (#489): its members as the Presentes, its Padrões on top of what the Dono
// had set (as a Programa), the Casa kept. The server's `usar-casa` (a plain post) and the browser's tap (#1578)
// fill the form by this same rule.

/** A Casa as the chip knows it. */
type HouseholdFill = {
  household: string
  members: readonly string[]
  defaults: HouseholdJson['defaults']
}

/** `draft` with the Casa's members as the Presentes, its defaults on top
 * and the Casa kept. */
export const fillFromHousehold = (
  draft: Partial<SessionRequestForm>,
  household: HouseholdFill,
): Partial<SessionRequestForm> => ({
  ...mergeReadFields(
    { ...draft, attendees: [...household.members] },
    household.defaults,
  ),
  household: household.household,
})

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
      service: 'real-debrid' | 'torbox' | 'alldebrid' | 'premiumize'
      key: string
    }
  | { kind: 'debrid-remove' }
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
  'debrid-remover',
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
  'administracao',
  'acesso',
  'criada',
  'renomeada',
  'posta',
  'tirada',
  'servicos',
  'debrid',
  'debrid-removido',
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

/** The actions read by a parser of their own. */
/** A Casa's DeepL key (#1944): one word, up to 200 letters. */
function deeplKey(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const key = form.key?.trim() ?? ''
  return key.length > 0 && key.length <= 200 && !/\s/.test(key)
    ? { kind: 'deepl', key }
    : 'chave-deepl'
}

const OWN_PARSERS: Partial<
  Record<
    (typeof ACTIONS)[number],
    (form: HouseholdActionInput) => HouseholdAction | HouseholdRefusal
  >
> = {
  'debrid-remover': () => ({ kind: 'debrid-remove' }),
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
  if (action === 'debrid') {
    const service = oneOf(
      ['real-debrid', 'torbox', 'alldebrid', 'premiumize'] as const,
      form.debridService?.[0]?.trim() || undefined,
    )
    const key = form.key ?? ''
    if (service === undefined) return 'servico'
    return key.length > 0 && key.length <= 8192
      ? { kind: 'debrid', service, key }
      : 'chave-debrid'
  }
  if (action === undefined) return 'acao'
  const person = form.person?.trim() || undefined
  if (person === undefined) return action === 'por' ? 'quem' : 'pessoa'
  return { kind: action === 'por' ? 'add' : 'remove', person }
}

/** The query a Casa page keeps: a notice or a refusal it knows. */
export const householdSearch = (search: Record<string, unknown>) => ({
  feito: isHouseholdNotice(search.feito) ? search.feito : undefined,
  erro: isHouseholdRefusal(search.erro) ? search.erro : undefined,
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
export const LIST_NOTICES = ['posto', 'tirado', 'falha', 'filme'] as const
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
