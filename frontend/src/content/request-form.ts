// O que assistir?'s form read into the request it asks: what only its screens and
// the server use. The refusals every page's query is checked against stay in
// `session-request.ts`, which every page loads.
import { mergeReadFields } from '@filmes/engine/merge-fields'
import type {
  BrowseCountRequest,
  HouseholdJson,
  ListFilter,
  ListFilterField,
  ListFilters,
} from '@filmes/engine'
import { PERSON_ID } from '@filmes/finder/filter-query'
import { kindOfFields } from '@filmes/finder/ask-words'
import {
  DEFAULT_OFFERS,
  MAX_CHILD_AGE,
  MIN_RATINGS,
  PRESENT_CHILD,
  UNSEEN_SHOWN,
} from '@filmes/finder/ask-fields'
import { oneOf, type MutationFields } from './form-fields'
import {
  fieldsOf,
  listFiltersOf,
  listStateOf,
  ORIGIN_GROUPS,
  SESSION_PARAMS,
  type ListState,
} from './gallery-search'
import type { RequestCommand } from './session-mutations'
import type { SessionRequestRefusal } from './session-request'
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
// `serie`, films or Séries de TV, #512; `anime`, only the Anime of
// `anime`, `serie` or `filme`, #3190). The Painel (#493): one `painel-<slider>` per
// slider, its step from 1 to 5, next to `painel-<slider>-padrao`, its
// default step, which the request leaves out. The tag picker (#588): `tags`
// (repeated, every chip, which pulls) and `so-tags` (repeated, the chips set
// to "só", which keep only their films).
//
// The filter sheet (#989) posts each list filter as two repeated fields, include and exclude (`SESSION_PARAMS`): the
// Clima's are `so-climas` and `sem-climas` (Só de and Nada de), the tag's `so-tags` and `sem-tags`, the person's
// `com` and `sem-com`, and the rest (`genero`, `decada`, `streaming`, `pais`, `idioma-original`, `premio`,
// `curadoria`, `saga`, `compositor`, `estudio`, each with its `sem-`) are the Restrição `list_filters` (`filters`,
// #988). A value both included and excluded is excluded. With them, the Galeria's filters of O que assistir?'s steps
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

/** Device requests use the same form fields as O que assistir?. Identity and the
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
  /** Only the Anime of that kind (#3190). */
  anime?: boolean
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

/** The badges of "Classificação indicativa" (#1531), as the Galeria's
 * "Classificação até". */
export const SESSION_AGE_RATINGS = ['L', '10', '12', '14', '16'] as const

/** The Galeria's filters O que assistir? asks with the list filters (#1531):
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
  const plain = offers.length === 0 || offers.join() === DEFAULT_OFFERS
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

/** The "só" tags when a title needs every one of them (`todas-tags=sim`,
 * #3843), which the MCP asks and an edit of its Session keeps. */
function allTagsOf(form: Filters): string[] | undefined {
  const tags = sideOf(sheetOf(form), 'tags', 'include') ?? []
  return field(form, 'todas-tags') === 'sim' && tags.length > 1
    ? tags
    : undefined
}

/** The include side, with those tags on it. */
function includedOf(
  include: ListFilter | undefined,
  form: Filters,
): ListFilters {
  const tags = allTagsOf(form)
  if (tags) return { include: { ...include, tags }, allTags: true }
  return include ? { include } : {}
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
    ...includedOf(lists?.include, form),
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
  return {
    tags: tags.length > 0 ? tags : undefined,
    onlyTags: allTagsOf(form) ? undefined : only,
  }
}

const checked = (form: Filters, name: string) =>
  form[name]?.[0] === 'sim' || undefined

/** "Só o que ninguém viu", on by default in a Sessão (#996): `false`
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

/** The edit form's mark that Só o que temos is the Casa's Coleção (#656),
 * so no service is needed. */
export const OURS_COLLECTION = 'so-a-colecao'

/** Só o que temos (#500): the services marked, or none for the Casa's
 * (`{}`), or an empty list for its Coleção alone; nothing with the chip
 * off. A value that is not an id is left out. */
function onlyOursOf(form: Filters): SessionRequestForm['onlyOurs'] {
  if (!checked(form, 'so-o-que-temos')) return undefined
  const services = [
    ...new Set(
      all(form, 'servico')
        .filter((id) => /^[1-9]\d{0,8}$/.test(id))
        .map(Number),
    ),
  ]
  return services.length > 0 || checked(form, OURS_COLLECTION)
    ? { services }
    : {}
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
export { MIN_RATINGS }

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

/** The people of the Com fulano (#650): their ids, each once; one
 * also turned away on the sheet is not. */
function withPeople(form: Filters) {
  const ids = all(form, 'com').flatMap((value) =>
    value
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  )
  if (ids.some((id) => !PERSON_ID.test(id))) throw new Refused('com')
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

/** The kind the form asks (`tipo` and `anime`); nothing for films. */
const kindOf = (form: Filters) =>
  kindOfFields(field(form, 'tipo'), field(form, 'anime'))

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
    ...kindOf(form),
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
  'attendees' | 'rule' | 'by' | 'kind' | 'anime' | 'household'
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
    // The Coleção alone: with none named, the engine keeps the Session's.
    if (asked.onlyOurs?.services?.length === 0) asked.onlyOurs = {}
    return { ok: asked }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.refusal }
    throw error
  }
}

// The edit's request back in the form's fields (#2980), for the app: its screen starts with them, as the site's form
// starts with its controls.

/** A field's value, or undefined where the form would refuse it. */
function loose<A>(value: () => A): A | undefined {
  try {
    return value()
  } catch (error) {
    if (error instanceof Refused) return undefined
    throw error
  }
}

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

/** The form as the Dono left it, for "Ler" to fill on top: every field she
 * set, refusing nothing; a number that would be refused is left out, and
 * sending the form says why. */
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
    ...kindOf(form),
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

// O que assistir?'s live count (#1634, map #1503): the request as the form holds it, read as the Galeria's count of the
// Candidatos (`browseCount` with `candidates`), the duration too (#1639). What it cannot read: the services (asked
// film by film of the TMDB), the child's age, the tag Restrições, the lists and the Parecido are left out, and named,
// so the number never claims them.

/** What the count leaves out, in the order the line names them. */
const UNCOUNTED = ['services', 'child', 'themes', 'lists', 'similar'] as const

export type Uncounted = (typeof UNCOUNTED)[number]

/** What the count reads, by where O que assistir? asks it, in its order: the
 * warning of few films names the ones to loosen. */
const COUNTED_STEPS = [
  'clima',
  'tempo',
  'parecido',
  'genero',
  'limites',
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
    genero: either(['genres']),
    origem:
      either(['decades', ...ORIGIN_GROUPS]) ||
      form.since !== undefined ||
      form.until !== undefined ||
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
  const asked = withoutServices(form.filters?.exclude)
  // The Anime of one kind is all of them without the other's.
  const exclude: ListFilter = form.anime
    ? { ...asked, kinds: [form.kind === 'show' ? 'film' : 'show'] }
    : asked
  const kind = form.anime ? 'anime' : form.kind
  const request: BrowseCountRequest = {
    candidates: true,
    ...(kind && { kind }),
    ...(form.since !== undefined && { since: form.since }),
    ...(form.until !== undefined && { until: form.until }),
    ...(form.minDuration !== undefined && { minDuration: form.minDuration }),
    ...(form.maxDuration !== undefined && { maxDuration: form.maxDuration }),
    ...(form.minRating !== undefined && { minRating: form.minRating }),
    ...(form.minVotes !== undefined && { minVotes: form.minVotes }),
    ...(form.filters?.allTags === true && { allTags: true }),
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
